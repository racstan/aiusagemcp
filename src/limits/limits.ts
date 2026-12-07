// Pure: usage limits (warnings), how much of each is used, and which ones should notify now.
// A limit notifies once per period: the first check that finds it crossed records the period (and the
// amount it had then); later checks in the same period stay quiet. A new period, or a changed amount,
// lets it notify again.
import { flattenDaily, inRange, monthStart, sumFlat, weekStart } from "../data/filter.js";
import { money, tokens } from "../data/format.js";
import type { UsageData } from "../data/types.js";

export type LimitPeriod = "day" | "week" | "month";
export type LimitMetric = "cost" | "tokens";
export const LIMIT_PERIODS: LimitPeriod[] = ["day", "week", "month"];
export const LIMIT_METRICS: LimitMetric[] = ["cost", "tokens"];

export interface Limit {
  id: string;
  period: LimitPeriod;
  /** cost is in US dollars; tokens counts input, output and cache tokens together. */
  metric: LimitMetric;
  amount: number;
  enabled: boolean;
}

export interface LimitSettings {
  /** Show a system notification when a limit is crossed. */
  notifications: boolean;
  /** How often (in minutes) the MCP server and the dashboard refresh usage and check the limits. */
  checkIntervalMinutes: number;
  /** Let the prompt hook (`aiusagemcp hook`) tell the user, and the agent, when a limit is over (all agents; was `claudeCodeHook`). */
  agentHook: boolean;
  limits: Limit[];
}

export const DEFAULT_CHECK_MINUTES = 5;
export const MIN_CHECK_MINUTES = 1;
export const MAX_CHECK_MINUTES = 1440;

/** Per limit id: the period it last notified (or, for the hook, told Claude Code) in, and its amount then. */
export type FiredState = Record<string, { period: string; amount: number }>;

export interface LimitStatus {
  limit: Limit;
  /** First day of the period (YYYY-MM-DD); also the key for the once-per-period rule. */
  periodStart: string;
  used: number;
  /** used / amount (1 = exactly at the limit). */
  ratio: number;
  over: boolean;
}

export const DEFAULT_SETTINGS: LimitSettings = { notifications: true, checkIntervalMinutes: DEFAULT_CHECK_MINUTES, agentHook: true, limits: [] };

export const periodStart = (period: LimitPeriod, today: string): string =>
  period === "day" ? today : period === "week" ? weekStart(today) : monthStart(today);

export const PERIOD_LABEL: Record<LimitPeriod, string> = { day: "Daily", week: "Weekly", month: "Monthly" };
export const PERIOD_NOUN: Record<LimitPeriod, string> = { day: "today", week: "this week", month: "this month" };

export const formatAmount = (metric: LimitMetric, n: number): string => (metric === "cost" ? money(n) : `${tokens(n)} tokens`);

export function limitStatuses(data: UsageData, settings: LimitSettings, today: string): LimitStatus[] {
  const flat = flattenDaily(data.daily);
  return settings.limits.map((limit) => {
    const start = periodStart(limit.period, today);
    const t = sumFlat(flat.filter((x) => inRange(x.date, { from: start, to: today })));
    const used = limit.metric === "cost" ? t.cost : t.total;
    const ratio = limit.amount > 0 ? used / limit.amount : 0;
    return { limit, periodStart: start, used, ratio, over: limit.amount > 0 && used >= limit.amount };
  });
}

/** Which limits should notify now, and the fired state to save afterwards. */
export function limitsToNotify(statuses: LimitStatus[], fired: FiredState): { notify: LimitStatus[]; fired: FiredState } {
  const next: FiredState = {};
  const notify: LimitStatus[] = [];
  for (const s of statuses) {
    const prev = fired[s.limit.id];
    // keep the record while its period is current, so a limit that drops back under (say, after an edit) stays quiet
    if (prev && prev.period === s.periodStart && prev.amount === s.limit.amount) next[s.limit.id] = prev;
    if (!s.limit.enabled || !s.over) continue;
    if (next[s.limit.id]) continue;
    notify.push(s);
    next[s.limit.id] = { period: s.periodStart, amount: s.limit.amount };
  }
  return { notify, fired: next };
}

export function notificationText(s: LimitStatus): { title: string; message: string } {
  const { limit } = s;
  return {
    title: `${PERIOD_LABEL[limit.period]} ${limit.metric === "cost" ? "cost" : "token"} limit reached`,
    message: `You have used ${formatAmount(limit.metric, s.used)} ${PERIOD_NOUN[limit.period]}, over your limit of ${formatAmount(limit.metric, limit.amount)}.`,
  };
}

/** The message the Claude Code hook shows, e.g. "aiusagemcp: you have used $59.30 today, over your daily limit of $50.00." */
export function hookText(s: LimitStatus): string {
  const { limit } = s;
  const what = `${PERIOD_LABEL[limit.period].toLowerCase()} ${limit.metric === "cost" ? "" : "token "}limit`;
  return `aiusagemcp: you have used ${formatAmount(limit.metric, s.used)} ${PERIOD_NOUN[limit.period]}, over your ${what} of ${formatAmount(limit.metric, limit.amount)}.`;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Checks a limit coming from the dashboard, an MCP tool or the settings file. Returns an error message or the limit. */
export function parseLimit(v: unknown): Limit | string {
  if (!isObj(v)) return "A limit must be an object";
  const { id, period, metric, amount, enabled } = v;
  if (typeof id !== "string" || !/^[\w-]{1,40}$/.test(id)) return "id must be 1 to 40 letters, digits, - or _";
  if (!LIMIT_PERIODS.includes(period as LimitPeriod)) return `period must be one of ${LIMIT_PERIODS.join(", ")}`;
  if (!LIMIT_METRICS.includes(metric as LimitMetric)) return `metric must be one of ${LIMIT_METRICS.join(", ")}`;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0 || amount > 1e12) return "amount must be a number above 0";
  if (enabled !== undefined && typeof enabled !== "boolean") return "enabled must be true or false";
  return { id, period: period as LimitPeriod, metric: metric as LimitMetric, amount, enabled: enabled ?? true };
}

export function parseSettings(v: unknown): LimitSettings | string {
  if (!isObj(v)) return "Settings must be an object";
  const notifications = v.notifications ?? true;
  if (typeof notifications !== "boolean") return "notifications must be true or false";
  const checkIntervalMinutes = v.checkIntervalMinutes ?? DEFAULT_CHECK_MINUTES;
  if (typeof checkIntervalMinutes !== "number" || !Number.isInteger(checkIntervalMinutes) || checkIntervalMinutes < MIN_CHECK_MINUTES || checkIntervalMinutes > MAX_CHECK_MINUTES)
    return `checkIntervalMinutes must be a whole number from ${MIN_CHECK_MINUTES} to ${MAX_CHECK_MINUTES}`;
  const agentHook = v.agentHook ?? v.claudeCodeHook ?? true; // claudeCodeHook is the name before other agents were supported
  if (typeof agentHook !== "boolean") return "agentHook must be true or false";
  const raw = v.limits ?? [];
  if (!Array.isArray(raw)) return "limits must be a list";
  if (raw.length > 50) return "At most 50 limits";
  const limits: Limit[] = [];
  for (const r of raw) {
    const l = parseLimit(r);
    if (typeof l === "string") return l;
    if (limits.some((x) => x.id === l.id)) return `Two limits have the id "${l.id}"`;
    limits.push(l);
  }
  return { notifications, checkIntervalMinutes, agentHook, limits };
}

/** A short id for a new limit, such as "month-cost" or "month-cost-2". */
export function newLimitId(existing: Limit[], period: LimitPeriod, metric: LimitMetric): string {
  const base = `${period}-${metric}`;
  let id = base;
  for (let n = 2; existing.some((l) => l.id === id); n++) id = `${base}-${n}`;
  return id;
}
