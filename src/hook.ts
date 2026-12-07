// `aiusagemcp hook [--agent <name>]`: what an AI agent runs before each prompt (Claude Code UserPromptSubmit, Codex
// UserPromptSubmit, Gemini CLI BeforeAgent, VS Code UserPromptSubmit). When a limit is over it tells the user
// (systemMessage) and, where the agent supports it, the model (additionalContext), once per limit per period and per agent. It must never block or break the
// prompt, so it is quick (a small cache the monitor keeps up to date instead of ccusage on every prompt), has a hard
// time budget, swallows every error and always exits 0.
import { dayString } from "./data/filter.js";
import { normalizeUsage } from "./data/normalize.js";
import { createCcusageRunner } from "./data/runner.js";
import { ccusageArgs } from "./data/store.js";
import { AGENTS, type AgentId } from "./agents.js";
import type { UsageData } from "./data/types.js";
import type { CacheStore, ConfigStore } from "./limits/config.js";
import { type Limit, type LimitStatus, hookText, limitStatuses, limitsToNotify, periodStart } from "./limits/limits.js";

/** The whole hook gives up after this long and says nothing. */
export const HOOK_BUDGET_MS = 4000;
/** The cache counts as fresh for one check interval plus this, since the monitor's next refresh may be a moment late. */
const CACHE_GRACE_MS = 60_000;

export type Refresh = (since: string) => Promise<UsageData>;

export interface HookDeps {
  config: ConfigStore;
  cache: CacheStore;
  /** Reads usage from this day on; may fail or hang (the hook then uses the old cache, or says nothing). */
  refresh: Refresh;
  /** Which agent's output format and once-per-period record to use (default claude). */
  agent?: AgentId;
  now?: () => Date;
  budgetMs?: number;
}

/** Usage read by the real ccusage: daily totals only, from the start of the earliest period, with cached prices. */
export const ccusageRefresh = (timeoutMs = HOOK_BUDGET_MS - 1000): Refresh => {
  const run = createCcusageRunner(timeoutMs);
  return async (since) => ({ daily: normalizeUsage(await run(ccusageArgs({ since, offline: true }).usage)).daily, sessions: [], blocks: [], hours: [] });
};

/** The cached statuses for the limits as they are now, or null when the cache does not cover them (a limit was added
 * or edited, or its period moved on). */
function coverage(cached: LimitStatus[] | undefined, limits: Limit[], today: string): LimitStatus[] | null {
  if (!cached) return null;
  const out: LimitStatus[] = [];
  for (const limit of limits) {
    const start = periodStart(limit.period, today);
    const c = cached.find((s) => s.limit.id === limit.id && s.limit.amount === limit.amount && s.limit.period === limit.period && s.limit.metric === limit.metric && s.periodStart === start);
    if (!c) return null;
    out.push({ ...c, limit });
  }
  return out;
}

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timed out")), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e: unknown) => { clearTimeout(t); reject(e instanceof Error ? e : new Error(String(e))); });
  });

/** The JSON to print for the agent, or null to print nothing. Never throws. */
export async function runHook(deps: HookDeps): Promise<string | null> {
  try {
    return await withTimeout(hookOutput(deps), deps.budgetMs ?? HOOK_BUDGET_MS);
  } catch {
    return null;
  }
}

async function hookOutput(deps: HookDeps): Promise<string | null> {
  const now = deps.now ?? (() => new Date());
  const { settings, hookFired } = deps.config.read();
  if (!settings.agentHook) return null;
  const agent = deps.agent ?? "claude";
  const enabled = settings.limits.filter((l) => l.enabled);
  if (enabled.length === 0) return null;
  const today = dayString(now());

  const cached = deps.cache.read();
  const age = cached ? now().getTime() - Date.parse(cached.updatedAt) : Infinity;
  const fresh = age >= -CACHE_GRACE_MS && age <= settings.checkIntervalMinutes * 60_000 + CACHE_GRACE_MS;
  let statuses = fresh ? coverage(cached?.statuses, enabled, today) : null;
  if (!statuses) {
    try {
      const since = enabled.map((l) => periodStart(l.period, today)).sort()[0]!;
      const data = await deps.refresh(since);
      const all = limitStatuses(data, settings, today);
      deps.cache.write({ updatedAt: now().toISOString(), statuses: all });
      statuses = coverage(all, enabled, today);
    } catch {
      statuses = coverage(cached?.statuses, enabled, today); // an old reading beats none
    }
  }
  if (!statuses) return null;

  const r = limitsToNotify(statuses, hookFired[agent] ?? {});
  if (r.notify.length === 0) return null;
  // record before printing, so a second prompt at the same moment stays quiet
  deps.config.saveHookFired(agent, r.fired);
  return hookJson(r.notify, agent);
}

/** The agent's documented output: the message is shown to the user, and the context goes to the model where the agent has a field for it. */
export function hookJson(over: LimitStatus[], agent: AgentId = "claude"): string {
  const messages = over.map(hookText);
  return JSON.stringify(
    AGENTS[agent].output(
      messages.join("\n"),
      `${messages.join(" ")} The user has already been shown this message, so there is no need to repeat it. Mention it briefly only if it matters for the request.`,
    ),
  );
}
