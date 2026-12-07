// The terminal summary: coloured tables of today / week / month / all-time, then agents and top models.
import { aggregate, addDays, dayString, flattenDaily, inRange, sumFlat, weekStart, monthStart, type DateRange } from "./data/filter.js";
import { money, percent, tokens } from "./data/format.js";
import type { UsageData } from "./data/types.js";

export interface Palette {
  bold: (s: string) => string;
  violet: (s: string) => string;
  pink: (s: string) => string;
  orange: (s: string) => string;
  teal: (s: string) => string;
  dim: (s: string) => string;
}

export function palette(color: boolean): Palette {
  const wrap = (code: string) => (s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  return { bold: wrap("1"), violet: wrap("38;5;135"), pink: wrap("38;5;168"), orange: wrap("38;5;208"), teal: wrap("38;5;37"), dim: wrap("2") };
}

export const useColor = (env: NodeJS.ProcessEnv = process.env, isTTY = process.stdout.isTTY): boolean =>
  !("NO_COLOR" in env && env.NO_COLOR !== "") && (env.FORCE_COLOR ? env.FORCE_COLOR !== "0" : Boolean(isTTY));

const visible = (s: string): number => s.replace(/\x1b\[[0-9;]*m/g, "").length;
const padL = (s: string, w: number): string => s + " ".repeat(Math.max(0, w - visible(s)));
const padR = (s: string, w: number): string => " ".repeat(Math.max(0, w - visible(s))) + s;

function table(head: string[], rows: string[][], p: Palette): string {
  const widths = head.map((h, i) => Math.max(visible(h), ...rows.map((r) => visible(r[i] ?? ""))));
  const line = (cells: string[], f?: (s: string) => string) =>
    "  " + cells.map((c, i) => (i === 0 ? padL(c, widths[i]!) : padR(c, widths[i]!))).map((c) => (f ? f(c) : c)).join("   ");
  return [line(head, (s) => p.bold(p.violet(s))), line(widths.map((w) => "─".repeat(w)), p.dim), ...rows.map((r) => line(r))].join("\n");
}

export interface PeriodTotals {
  label: string;
  cost: number;
  tokens: number;
}

export interface SummaryModel {
  periods: PeriodTotals[];
  agents: { key: string; cost: number; tokens: number; share: number }[];
  models: { key: string; cost: number; tokens: number; share: number }[];
}

export function buildSummary(data: UsageData, today = dayString(new Date())): SummaryModel {
  const flat = flattenDaily(data.daily);
  const range = (from: string | null, to: string | null): DateRange => ({ from, to });
  const period = (label: string, r: DateRange): PeriodTotals => {
    const t = sumFlat(flat.filter((x) => inRange(x.date, r)));
    return { label, cost: t.cost, tokens: t.total };
  };
  const all = sumFlat(flat);
  const share = (cost: number) => (all.cost > 0 ? cost / all.cost : 0);
  return {
    periods: [
      period("Today", range(today, today)),
      period("This week", range(weekStart(today), today)),
      period("This month", range(monthStart(today), today)),
      period("Last 30 days", range(addDays(today, -29), today)),
      period("All time", range(null, null)),
    ],
    agents: aggregate(flat, "agent").map((a) => ({ key: a.key, cost: a.cost, tokens: a.total, share: share(a.cost) })),
    models: aggregate(flat, "model").slice(0, 5).map((a) => ({ key: a.key, cost: a.cost, tokens: a.total, share: share(a.cost) })),
  };
}

export function renderSummary(model: SummaryModel, color: boolean): string {
  const p = palette(color);
  const pct = (n: number) => percent(n, 1);
  const out: string[] = [];
  out.push("", `  ${p.bold(p.violet("aiusagemcp"))} ${p.dim("· usage and cost")}`, "");
  out.push(table(["Period", "Cost", "Tokens"], model.periods.map((x) => [x.label, p.pink(money(x.cost)), tokens(x.tokens)]), p), "");
  out.push(p.bold("  By agent"));
  out.push(table(["Agent", "Cost", "Tokens", "Share"], model.agents.map((x) => [x.key, p.orange(money(x.cost)), tokens(x.tokens), pct(x.share)]), p), "");
  out.push(p.bold("  Top models"));
  out.push(table(["Model", "Cost", "Tokens", "Share"], model.models.map((x) => [x.key, p.teal(money(x.cost)), tokens(x.tokens), pct(x.share)]), p), "");
  return out.join("\n");
}
