// The MCP server (stdio): usage and cost from ccusage as tools, plus the warning limits.
import { agentHookStatuses } from "./hookInstall.js";
import type { AgentId } from "./agents.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { addDays, aggregate, dayString, flattenDaily, inRange, monthStart, sumFlat, weekStart, type DateRange } from "./data/filter.js";
import type { UsageStore } from "./data/store.js";
import type { UsageResponse } from "./data/types.js";
import type { ConfigStore } from "./limits/config.js";
import { LIMIT_METRICS, LIMIT_PERIODS, MAX_CHECK_MINUTES, MIN_CHECK_MINUTES, type Limit, type LimitStatus, newLimitId, parseLimit } from "./limits/limits.js";
import type { LimitMonitor } from "./limits/monitor.js";
import { type Notifier, sendTestNotification } from "./limits/notify.js";
import { buildSummary } from "./summary.js";

/** Usage older than this is refreshed before a tool answers. */
export const MAX_AGE_MS = 2 * 60_000;

export interface McpOptions {
  store: UsageStore;
  config: ConfigStore;
  monitor: LimitMonitor;
  notify: Notifier;
  version: string;
  now?: () => Date;
  /** Hook files to look for each agent's hook in; default the user's. Tests point them at a temp dir. */
  agentHookPaths?: Partial<Record<AgentId, string>>;
}

const PERIODS = ["today", "yesterday", "this_week", "this_month", "last_7_days", "last_30_days", "all"] as const;
type Period = (typeof PERIODS)[number];

export function periodRange(p: Period, today: string): DateRange {
  switch (p) {
    case "today": return { from: today, to: today };
    case "yesterday": return { from: addDays(today, -1), to: addDays(today, -1) };
    case "this_week": return { from: weekStart(today), to: today };
    case "this_month": return { from: monthStart(today), to: today };
    case "last_7_days": return { from: addDays(today, -6), to: today };
    case "last_30_days": return { from: addDays(today, -29), to: today };
    case "all": return { from: null, to: null };
  }
}

const usd = (n: number): number => Math.round(n * 10_000) / 10_000;
const json = (v: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(v, null, 2) }] });
const fail = (message: string): CallToolResult => ({ content: [{ type: "text", text: message }], isError: true });

const statusJson = (s: LimitStatus) => ({
  ...s.limit,
  periodStart: s.periodStart,
  used: s.limit.metric === "cost" ? usd(s.used) : s.used,
  percentUsed: Math.round(s.ratio * 1000) / 10,
  over: s.over,
});

export function createMcpServer(opts: McpOptions): McpServer {
  const now = opts.now ?? (() => new Date());
  const server = new McpServer(
    { name: "aiusagemcp", version: opts.version },
    { instructions: "Usage and cost of the user's AI coding agents (Claude Code, Codex, Gemini CLI and more), read from local logs with ccusage. Costs are in US dollars. Limits are warnings: when usage crosses one, the user gets a system notification (and, with the prompt hook installed for an agent such as Claude Code, Codex CLI, Gemini CLI or VS Code, a message in that agent on the next prompt) once per period." },
  );

  const fresh = async (): Promise<UsageResponse> => {
    const r = opts.store.get();
    const old = !r.updatedAt || now().getTime() - new Date(r.updatedAt).getTime() > MAX_AGE_MS;
    return !r.loaded || old ? opts.store.refresh() : r;
  };
  const withData = async (f: (r: UsageResponse) => CallToolResult): Promise<CallToolResult> => {
    const r = await fresh();
    if (r.updatedAt === null) return fail(`ccusage could not read your usage: ${r.errors.map((e) => e.message).join("; ") || "no data"}`);
    const out = f(r);
    if (r.errors.length > 0 && out.content[0]?.type === "text") out.content.push({ type: "text", text: `Warning: some sources failed: ${r.errors.map((e) => `${e.source}: ${e.message}`).join("; ")}` });
    return out;
  };

  server.registerTool("get_usage_summary", {
    title: "Usage summary",
    description: "Cost (USD) and tokens for today, this week, this month, the last 30 days and all time, with totals per agent and the top models.",
    annotations: { readOnlyHint: true },
  }, () => withData((r) => {
    const s = buildSummary(r.data, dayString(now()));
    return json({
      updatedAt: r.updatedAt,
      periods: s.periods.map((p) => ({ period: p.label, costUsd: usd(p.cost), tokens: p.tokens })),
      agents: s.agents.map((a) => ({ agent: a.key, costUsd: usd(a.cost), tokens: a.tokens })),
      topModels: s.models.map((m) => ({ model: m.key, costUsd: usd(m.cost), tokens: m.tokens })),
    });
  }));

  server.registerTool("get_usage", {
    title: "Usage for a period",
    description: "Cost (USD) and tokens for one period, broken down by agent, by model and by day. Give a period, or from/to dates (YYYY-MM-DD, local time) for a custom range.",
    inputSchema: {
      period: z.enum(PERIODS).optional().describe("Default today. Ignored when from or to is given."),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("First day, YYYY-MM-DD"),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Last day, YYYY-MM-DD"),
    },
    annotations: { readOnlyHint: true },
  }, ({ period, from, to }) => withData((r) => {
    const today = dayString(now());
    const range: DateRange = from || to ? { from: from ?? null, to: to ?? null } : periodRange(period ?? "today", today);
    const rows = flattenDaily(r.data.daily).filter((x) => inRange(x.date, range));
    const t = sumFlat(rows);
    const days = new Map<string, { cost: number; tokens: number }>();
    for (const x of rows) {
      const d = days.get(x.date) ?? { cost: 0, tokens: 0 };
      d.cost += x.cost;
      d.tokens += x.input + x.output + x.cacheWrite + x.cacheRead;
      days.set(x.date, d);
    }
    return json({
      range: { from: range.from, to: range.to },
      costUsd: usd(t.cost),
      tokens: { total: t.total, input: t.input, output: t.output, cacheWrite: t.cacheWrite, cacheRead: t.cacheRead },
      byAgent: aggregate(rows, "agent").map((a) => ({ agent: a.key, costUsd: usd(a.cost), tokens: a.total })),
      byModel: aggregate(rows, "model").map((a) => ({ model: a.key, costUsd: usd(a.cost), tokens: a.total })),
      byDay: [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, d]) => ({ date, costUsd: usd(d.cost), tokens: d.tokens })),
    });
  }));

  server.registerTool("list_limits", {
    title: "List limits",
    description: "The warning limits, how much of each is used in its current period, whether system notifications and the agent prompt hook are on, which agents have the hook installed, and how often (in minutes) usage is checked.",
    annotations: { readOnlyHint: true },
  }, async () => {
    const { settings } = opts.config.read();
    const r = await fresh();
    return json({
      notifications: settings.notifications,
      checkIntervalMinutes: settings.checkIntervalMinutes,
      agentHook: settings.agentHook,
      hookAgents: agentHookStatuses(opts.agentHookPaths).map(({ id, name, installed }) => ({ id, name, installed })),
      settingsFile: opts.config.path,
      limits: r.updatedAt === null ? settings.limits : opts.monitor.statuses(r.data).map(statusJson),
    });
  });

  server.registerTool("set_limit", {
    title: "Add or change a limit",
    description: "Adds a warning limit, or changes the one with this id. When usage in the period reaches the amount, a system notification is shown once per period.",
    inputSchema: {
      id: z.string().optional().describe("Id of the limit to change; leave out to add a new one"),
      period: z.enum(LIMIT_PERIODS as [string, ...string[]]).describe("day, week (Monday to Sunday) or month"),
      metric: z.enum(LIMIT_METRICS as [string, ...string[]]).describe("cost (US dollars) or tokens (all token kinds together)"),
      amount: z.number().positive().describe("The limit, in dollars or tokens"),
      enabled: z.boolean().optional().describe("Default true"),
    },
  }, async (a) => {
    const { settings } = opts.config.read();
    const id = a.id ?? newLimitId(settings.limits, a.period as Limit["period"], a.metric as Limit["metric"]);
    const l = parseLimit({ ...a, id });
    if (typeof l === "string") return fail(l);
    const i = settings.limits.findIndex((x) => x.id === id);
    if (i < 0 && a.id) return fail(`No limit has the id "${a.id}"`);
    const limits = i < 0 ? [...settings.limits, l] : settings.limits.map((x) => (x.id === id ? l : x));
    if (limits.length > 50) return fail("At most 50 limits");
    opts.config.saveSettings({ ...settings, limits });
    const r = opts.store.get();
    if (r.updatedAt !== null) void opts.monitor.check(r.data, r.updatedAt).catch(() => {}); // a toast can take seconds to report back
    return json({ saved: l, limits });
  });

  server.registerTool("remove_limit", {
    title: "Remove a limit",
    description: "Removes the warning limit with this id.",
    inputSchema: { id: z.string() },
    annotations: { destructiveHint: true, idempotentHint: true },
  }, ({ id }) => {
    const { settings } = opts.config.read();
    if (!settings.limits.some((l) => l.id === id)) return fail(`No limit has the id "${id}"`);
    const limits = settings.limits.filter((l) => l.id !== id);
    opts.config.saveSettings({ ...settings, limits });
    return json({ removed: id, limits });
  });

  server.registerTool("set_notifications", {
    title: "Change notification settings",
    description: "Turns the system notifications for crossed limits on or off, turns the agent hook on or off (it tells the user in their AI agent when a limit is over; it must also be installed per agent with `aiusagemcp hook install --agent <claude|codex|gemini|vscode>`), and sets how often usage is checked. Give any of them; the limits stay.",
    inputSchema: {
      enabled: z.boolean().optional().describe("System notifications on or off"),
      agentHook: z.boolean().optional().describe("The hook message in the user's AI agents on or off"),
      claudeCodeHook: z.boolean().optional().describe("Old name of agentHook"),
      checkIntervalMinutes: z.number().int().min(MIN_CHECK_MINUTES).max(MAX_CHECK_MINUTES).optional().describe("Check usage every this many minutes (1 to 1440, default 5)"),
    },
    annotations: { idempotentHint: true },
  }, ({ enabled, agentHook: hook, claudeCodeHook, checkIntervalMinutes }) => {
    const agentHook = hook ?? claudeCodeHook;
    if (enabled === undefined && agentHook === undefined && checkIntervalMinutes === undefined) return fail("Give at least one of enabled, agentHook or checkIntervalMinutes");
    const { settings } = opts.config.read();
    const next = {
      ...settings,
      ...(enabled === undefined ? {} : { notifications: enabled }),
      ...(agentHook === undefined ? {} : { agentHook }),
      ...(checkIntervalMinutes === undefined ? {} : { checkIntervalMinutes }),
    };
    opts.config.saveSettings(next);
    return json({ notifications: next.notifications, agentHook: next.agentHook, checkIntervalMinutes: next.checkIntervalMinutes });
  });

  server.registerTool("send_test_notification", {
    title: "Send a test notification",
    description: "Shows a test system notification, to check that notifications reach the user on this computer.",
  }, async () => {
    const r = await sendTestNotification(opts.notify);
    return r.ok ? json({ sent: true }) : fail(`The notification could not be shown: ${r.error ?? "unknown error"}`);
  });

  return server;
}
