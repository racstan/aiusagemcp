// Series colours follow the entity, never its rank in the current view: the order is fixed by all-time cost, so
// filtering never repaints the survivors. The first eight get DESIGN.md's series colours, the rest share "Other".
import type { Flat } from "../data/filter.js";
import type { SessionRow } from "../data/types.js";

export const OTHER_KEY = "Other";
export const OTHER_COLOR = "var(--other)";
export const MAX_SERIES = 8;

export interface Colors {
  agent: (key: string) => string;
  model: (key: string) => string;
  project: (key: string) => string;
}

const rank = (totals: Map<string, number>): Map<string, number> =>
  new Map([...totals.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k], i) => [k, i] as const));

const colorFrom = (order: Map<string, number>) => (key: string): string => {
  const i = order.get(key);
  return i === undefined || i >= MAX_SERIES ? OTHER_COLOR : `var(--c${i + 1})`;
};

export function makeColors(flat: Flat[], sessions: SessionRow[]): Colors {
  const agents = new Map<string, number>();
  const models = new Map<string, number>();
  const projects = new Map<string, number>();
  for (const r of flat) {
    agents.set(r.agent, (agents.get(r.agent) ?? 0) + r.cost);
    models.set(r.model, (models.get(r.model) ?? 0) + r.cost);
  }
  for (const s of sessions) {
    const cost = s.models.reduce((a, m) => a + m.cost, 0);
    const p = s.project ?? "Unknown";
    projects.set(p, (projects.get(p) ?? 0) + cost);
  }
  return { agent: colorFrom(rank(agents)), model: colorFrom(rank(models)), project: colorFrom(rank(projects)) };
}

/** Keeps the first seven keys and folds the rest into "Other". */
export function foldKeys(keys: string[], max = MAX_SERIES - 1): { shown: string[]; hasOther: boolean } {
  return keys.length > max + 1 ? { shown: keys.slice(0, max), hasOther: true } : { shown: keys, hasOther: false };
}
