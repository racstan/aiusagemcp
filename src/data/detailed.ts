// The "Detailed usage" page, as pure functions: the time window, which hourly buckets fall in it, and the totals.
// All window arithmetic uses the local time of the Date it is given (the browser's), never a fixed zone.
import { type Filters, type Flat, type SeriesPoint, addDays, dayString, filterFlat, monthStart, sumFlat, weekStart } from "./filter.js";
import type { BlockRow, Tokens } from "./types.js";

export type DetailPreset = "1d" | "today" | "5h" | "12h" | "week" | "month" | "custom";
export const DETAIL_PRESETS: DetailPreset[] = ["1d", "today", "5h", "12h", "week", "month", "custom"];
export const DETAIL_LABELS: Record<DetailPreset, string> = {
  "1d": "1 day", today: "Today", "5h": "5 hours", "12h": "12 hours", week: "This week", month: "This month", custom: "Custom",
};

export interface DetailChoice {
  preset: DetailPreset;
  /** Custom only: local date-time as in an <input type="datetime-local">, "YYYY-MM-DDTHH:mm". */
  from: string;
  to: string;
}
export const DEFAULT_DETAIL: DetailChoice = { preset: "1d", from: "", to: "" };

export interface TimeWindow {
  from: Date;
  to: Date;
  /** Set when the window covers whole local days (it starts at a midnight): the daily data can then be added. */
  days: { from: string; to: string } | null;
}

const HOUR = 3_600_000;
const p2 = (n: number) => String(n).padStart(2, "0");

/** 00:00 local time of a YYYY-MM-DD day. */
export const startOfLocalDay = (day: string): Date => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
};

/** The value an <input type="datetime-local"> holds for this moment. */
export const toLocalInput = (d: Date): string => `${dayString(d)}T${p2(d.getHours())}:${p2(d.getMinutes())}`;

const LOCAL_INPUT = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/;
function parseLocalInput(s: string): { date: Date; day: string; hhmm: string } | null {
  const m = LOCAL_INPUT.exec(s);
  if (!m) return null;
  const [y, mo, d] = m[1]!.split("-").map(Number);
  const date = new Date(y!, mo! - 1, d!, Number(m[2]), Number(m[3]));
  return Number.isNaN(date.getTime()) ? null : { date, day: m[1]!, hhmm: `${m[2]}:${m[3]}` };
}

/** The window a choice means at `now`; null for a custom choice that is empty or backwards. */
export function resolveWindow(c: DetailChoice, now: Date): TimeWindow | null {
  const today = dayString(now);
  const fromDay = (day: string): TimeWindow => ({ from: startOfLocalDay(day), to: now, days: { from: day, to: today } });
  switch (c.preset) {
    case "1d": return fromDay(addDays(today, -1)); // since 00:00 yesterday, not a rolling 24 hours
    case "today": return fromDay(today);
    case "week": return fromDay(weekStart(today));
    case "month": return fromDay(monthStart(today));
    case "5h": return { from: new Date(now.getTime() - 5 * HOUR), to: now, days: null };
    case "12h": return { from: new Date(now.getTime() - 12 * HOUR), to: now, days: null };
    case "custom": {
      const a = parseLocalInput(c.from);
      const b = parseLocalInput(c.to);
      if (!a || !b || a.date.getTime() >= b.date.getTime()) return null;
      // whole days: starts at 00:00 and ends at 23:59 (that day) or at 00:00 (the end of the day before)
      const endDay = b.hhmm === "23:59" ? b.day : b.hhmm === "00:00" ? addDays(b.day, -1) : null;
      const whole = a.hhmm === "00:00" && endDay !== null && endDay >= a.day;
      return { from: a.date, to: b.date, days: whole ? { from: a.day, to: endDay } : null };
    }
  }
}

/** An hourly bucket (UTC hour) counts when it overlaps the window. */
export const bucketInWindow = (startIso: string, w: TimeWindow): boolean => {
  const s = new Date(startIso).getTime();
  return !Number.isNaN(s) && s < w.to.getTime() && s + HOUR > w.from.getTime();
};

/** True when local time is not a whole number of hours from UTC (India +05:30, Nepal +05:45, ...). */
export const hasFractionalOffset = (d: Date): boolean => d.getTimezoneOffset() % 60 !== 0;

export interface HourRow {
  id: string;
  /** ISO start of the UTC hour. */
  start: string;
  models: string[];
  tokens: Tokens & { total: number };
  cost: number;
}

export interface DetailTotals extends Tokens {
  total: number;
  cost: number;
}

export interface Detailed {
  /** Hours that had usage, oldest first. */
  rows: HourRow[];
  /** Cost per hour over the whole window, empty hours as zero, oldest first. */
  chart: SeriesPoint[];
  /** Other agents' daily totals for the same days; null when not applicable or nothing to add. */
  other: DetailTotals | null;
  /** True for hour windows when other agents exist in the data but cannot be shown. */
  otherSkipped: boolean;
  /** Claude hours plus other agents. */
  totals: DetailTotals;
}

const zero = (): DetailTotals => ({ input: 0, output: 0, cacheWrite: 0, cacheRead: 0, total: 0, cost: 0 });
const MAX_BARS = 24 * 93;
export const CLAUDE = "claude";

export function buildDetailed(input: { hours: BlockRow[]; flat: Flat[]; window: TimeWindow; filters: Pick<Filters, "agents" | "models" | "text"> }): Detailed {
  const { hours, flat, window: w, filters: f } = input;
  const q = f.text.trim().toLowerCase();
  // hourly data is Claude Code only; the model filter keeps a whole hour when any of its models is picked
  const agentOk = f.agents.length === 0 || f.agents.includes(CLAUDE);
  const rows: HourRow[] = hours
    .filter((b) => agentOk && !b.isGap && bucketInWindow(b.start, w))
    .filter((b) => f.models.length === 0 || b.models.some((m) => f.models.includes(m)))
    .filter((b) => !q || CLAUDE.includes(q) || b.models.some((m) => m.toLowerCase().includes(q)))
    .map((b) => ({ id: b.id, start: new Date(b.start).toISOString(), models: b.models, tokens: b.tokens, cost: b.cost }))
    .sort((a, b) => a.start.localeCompare(b.start));

  const totals = zero();
  const byHour = new Map<string, number>();
  for (const r of rows) {
    totals.input += r.tokens.input; totals.output += r.tokens.output; totals.cacheWrite += r.tokens.cacheWrite; totals.cacheRead += r.tokens.cacheRead;
    totals.total += r.tokens.total; totals.cost += r.cost;
    byHour.set(r.start, (byHour.get(r.start) ?? 0) + r.cost);
  }

  const chart: SeriesPoint[] = [];
  const first = Math.floor(w.from.getTime() / HOUR) * HOUR;
  const last = Math.floor((w.to.getTime() - 1) / HOUR) * HOUR;
  for (let t = first, n = 0; t <= last && n < MAX_BARS; t += HOUR, n++) {
    const key = new Date(t).toISOString();
    const cost = byHour.get(key) ?? 0;
    chart.push({ bucket: key, total: cost, parts: { Cost: cost } });
  }

  const others = flat.filter((r) => r.agent !== CLAUDE);
  let other: DetailTotals | null = null;
  if (w.days) {
    const picked = filterFlat(others, { ...f, range: "all", from: "", to: "", minCost: 0 }, w.days);
    const s = sumFlat(picked);
    if (s.cost > 0 || s.total > 0) {
      other = { input: s.input, output: s.output, cacheWrite: s.cacheWrite, cacheRead: s.cacheRead, total: s.total, cost: s.cost };
      for (const k of ["input", "output", "cacheWrite", "cacheRead", "total", "cost"] as const) totals[k] += other[k];
    }
  }
  return { rows, chart, other, otherSkipped: !w.days && others.length > 0, totals };
}
