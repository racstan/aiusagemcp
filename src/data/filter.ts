// Pure filtering and aggregation over the normalised model. Used by the dashboard (in the browser) and the CLI
// summary, so it must not import anything from Node.
import { localDay } from "./normalize.js";
import type { DailyRow, ModelPart, SessionRow, Tokens } from "./types.js";

export type RangePreset = "7d" | "30d" | "90d" | "month" | "all" | "custom";

export interface Filters {
  range: RangePreset;
  /** Custom range, YYYY-MM-DD (inclusive). */
  from: string;
  to: string;
  agents: string[];
  models: string[];
  text: string;
  /** Sessions page only: minimum session cost. */
  minCost: number;
}

export const DEFAULT_FILTERS: Filters = { range: "30d", from: "", to: "", agents: [], models: [], text: "", minCost: 0 };

export interface Agg extends Tokens {
  key: string;
  cost: number;
  total: number;
  sessions: number;
}

export const emptyAgg = (key: string): Agg => ({ key, cost: 0, input: 0, output: 0, cacheWrite: 0, cacheRead: 0, total: 0, sessions: 0 });

export function addPart(a: Agg, p: Tokens & { cost: number }): void {
  a.cost += p.cost;
  a.input += p.input;
  a.output += p.output;
  a.cacheWrite += p.cacheWrite;
  a.cacheRead += p.cacheRead;
  a.total += p.input + p.output + p.cacheWrite + p.cacheRead;
}

// ---- dates (all YYYY-MM-DD strings, calendar arithmetic done in UTC so DST cannot shift a day)

const p2 = (n: number) => String(n).padStart(2, "0");
export const dayString = (d: Date): string => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const toUtc = (s: string): number => {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
};
const fromUtc = (t: number): string => {
  const d = new Date(t);
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
};
export const addDays = (s: string, n: number): string => fromUtc(toUtc(s) + n * 86_400_000);
export const daysBetween = (a: string, b: string): number => Math.round((toUtc(b) - toUtc(a)) / 86_400_000);

/** Monday of the week containing the day. */
export const weekStart = (s: string): string => {
  const dow = new Date(toUtc(s)).getUTCDay(); // 0 = Sunday
  return addDays(s, -((dow + 6) % 7));
};
export const monthStart = (s: string): string => `${s.slice(0, 7)}-01`;

export type Bucket = "day" | "week" | "month";
export const bucketOf = (date: string, b: Bucket): string => (b === "day" ? date : b === "week" ? weekStart(date) : monthStart(date));

export interface DateRange {
  from: string | null;
  to: string | null;
}

/** The inclusive day range a filter selects, relative to `today`. Null ends are open. */
export function resolveRange(f: Pick<Filters, "range" | "from" | "to">, today: string): DateRange {
  switch (f.range) {
    case "7d": return { from: addDays(today, -6), to: today };
    case "30d": return { from: addDays(today, -29), to: today };
    case "90d": return { from: addDays(today, -89), to: today };
    case "month": return { from: monthStart(today), to: today };
    case "custom": return { from: f.from || null, to: f.to || null };
    default: return { from: null, to: null };
  }
}

/** The equal-length period right before `r`; null when the range is open on either side. */
export function previousRange(r: DateRange): DateRange | null {
  if (!r.from || !r.to) return null;
  const n = daysBetween(r.from, r.to) + 1;
  return { from: addDays(r.from, -n), to: addDays(r.from, -1) };
}

export const inRange = (date: string, r: DateRange): boolean => (!r.from || date >= r.from) && (!r.to || date <= r.to);

// ---- daily rows

export interface Flat extends Tokens {
  date: string;
  agent: string;
  model: string;
  cost: number;
}

export function flattenDaily(daily: DailyRow[]): Flat[] {
  const out: Flat[] = [];
  for (const d of daily) for (const a of d.agents) for (const m of a.models) out.push({ date: d.date, agent: a.agent, ...m });
  return out;
}

const matchesText = (text: string, ...fields: (string | null)[]): boolean => {
  const q = text.trim().toLowerCase();
  return !q || fields.some((f) => (f ?? "").toLowerCase().includes(q));
};

/** Rows inside `range` that match the agent, model and text filters (exact: agent and model apply to the same row). */
export function filterFlat(rows: Flat[], f: Filters, range: DateRange): Flat[] {
  return rows.filter(
    (r) =>
      inRange(r.date, range) &&
      (f.agents.length === 0 || f.agents.includes(r.agent)) &&
      (f.models.length === 0 || f.models.includes(r.model)) &&
      matchesText(f.text, r.agent, r.model),
  );
}

export function aggregate(rows: Flat[], key: "agent" | "model"): Agg[] {
  const m = new Map<string, Agg>();
  for (const r of rows) {
    const k = r[key];
    let a = m.get(k);
    if (!a) m.set(k, (a = emptyAgg(k)));
    addPart(a, r);
  }
  return [...m.values()].sort((a, b) => b.cost - a.cost);
}

export function sumFlat(rows: Flat[]): Agg {
  const a = emptyAgg("all");
  for (const r of rows) addPart(a, r);
  return a;
}

export interface SeriesPoint {
  bucket: string;
  total: number;
  parts: Record<string, number>;
}

/** Cost over time, bucketed by day/week/month and split by agent or model. Missing days are filled with zeros. */
export function costSeries(rows: Flat[], bucket: Bucket, by: "agent" | "model", range: DateRange): { points: SeriesPoint[]; keys: string[] } {
  const m = new Map<string, SeriesPoint>();
  const totals = new Map<string, number>();
  for (const r of rows) {
    const b = bucketOf(r.date, bucket);
    let p = m.get(b);
    if (!p) m.set(b, (p = { bucket: b, total: 0, parts: {} }));
    p.total += r.cost;
    p.parts[r[by]] = (p.parts[r[by]] ?? 0) + r.cost;
    totals.set(r[by], (totals.get(r[by]) ?? 0) + r.cost);
  }
  const keys = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const days = [...m.keys()].sort();
  const first = range.from ? bucketOf(range.from, bucket) : days[0];
  const last = range.to ? bucketOf(range.to, bucket) : days[days.length - 1];
  if (first && last && first <= last) {
    for (let b = first, guard = 0; b <= last && guard < 4000; guard++) {
      if (!m.has(b)) m.set(b, { bucket: b, total: 0, parts: {} });
      b = bucket === "day" ? addDays(b, 1) : bucket === "week" ? addDays(b, 7) : fromUtc(Date.UTC(Number(b.slice(0, 4)), Number(b.slice(5, 7)), 1));
    }
  }
  return { points: [...m.values()].sort((a, b) => a.bucket.localeCompare(b.bucket)), keys };
}

// ---- sessions

export interface FilteredSession {
  session: SessionRow;
  /** The model parts that match the model filter (all when none is set). */
  models: ModelPart[];
  day: string;
  cost: number;
  tokens: Tokens & { total: number };
}

export function filterSessions(sessions: SessionRow[], f: Filters, range: DateRange, useMinCost = false): FilteredSession[] {
  const out: FilteredSession[] = [];
  for (const s of sessions) {
    const day = s.last ? localDay(s.last) : "";
    if (!day || !inRange(day, range)) continue;
    if (f.agents.length > 0 && !f.agents.includes(s.agent)) continue;
    const models = f.models.length === 0 ? s.models : s.models.filter((m) => f.models.includes(m.model));
    if (models.length === 0) continue;
    if (!matchesText(f.text, s.agent, s.project, s.id, ...s.models.map((m) => m.model))) continue;
    const a = emptyAgg("s");
    for (const m of models) addPart(a, m);
    if (useMinCost && f.minCost > 0 && a.cost < f.minCost) continue;
    out.push({ session: s, models, day, cost: a.cost, tokens: { input: a.input, output: a.output, cacheWrite: a.cacheWrite, cacheRead: a.cacheRead, total: a.total } });
  }
  return out;
}

export const UNKNOWN_PROJECT = "Unknown";

/** Cost / token / session counts per agent, model or project, from filtered sessions. */
export function aggregateSessions(rows: FilteredSession[], key: "agent" | "model" | "project"): Agg[] {
  const m = new Map<string, Agg>();
  const bump = (k: string, p: Tokens & { cost: number }, sessionId: string, seen: Map<string, Set<string>>) => {
    let a = m.get(k);
    if (!a) m.set(k, (a = emptyAgg(k)));
    addPart(a, p);
    let set = seen.get(k);
    if (!set) seen.set(k, (set = new Set()));
    if (!set.has(sessionId)) {
      set.add(sessionId);
      a.sessions++;
    }
  };
  const seen = new Map<string, Set<string>>();
  for (const r of rows) {
    if (key === "model") for (const p of r.models) bump(p.model, p, r.session.id, seen);
    else {
      const k = key === "agent" ? r.session.agent : (r.session.project ?? UNKNOWN_PROJECT);
      for (const p of r.models) bump(k, p, r.session.id, seen);
    }
  }
  return [...m.values()].sort((a, b) => b.cost - a.cost);
}

/** Session counts per agent / model for a table that is built from daily rows. */
export function sessionCounts(rows: FilteredSession[], key: "agent" | "model"): Map<string, number> {
  return new Map(aggregateSessions(rows, key).map((a) => [a.key, a.sessions]));
}

// ---- sorting and CSV

export type SortDir = "asc" | "desc";

export function sortBy<T>(rows: T[], get: (r: T) => string | number, dir: SortDir): T[] {
  const mul = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = get(a);
    const y = get(b);
    return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * mul;
  });
}

export function csvEscape(v: string | number): string {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: (string | number)[][]): string {
  return [header, ...rows].map((r) => r.map(csvEscape).join(",")).join("\r\n") + "\r\n";
}
