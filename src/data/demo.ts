// Made-up usage data for `--demo` (screenshots, trying the dashboard without any logs). Deterministic for a
// seed, relative to "now", and shaped exactly like ccusage's JSON so the normal normalisers read it. It never
// runs ccusage and describes no real person, project or cost.
import type { CcusageRunner } from "./runner.js";

type Obj = Record<string, unknown>;

export const DEMO_DAYS = 120;
export const DEMO_SEED = 20260101;

/** Small seeded PRNG (mulberry32): the same seed always gives the same numbers. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** USD per million tokens: input, output, cache write, cache read. */
const PRICES: Record<string, [number, number, number, number]> = {
  "claude-opus-4-5": [5, 25, 6.25, 0.5],
  "claude-opus-4-1": [15, 75, 18.75, 1.5],
  "claude-sonnet-4-5": [3, 15, 3.75, 0.3],
  "claude-haiku-4-5": [1, 5, 1.25, 0.1],
  "gpt-5-codex": [1.25, 10, 0, 0.125],
  "gemini-2.5-pro": [1.25, 10, 0, 0.31],
  "gemini-2.5-flash": [0.3, 2.5, 0, 0.075],
  "qwen3-coder": [0.4, 1.6, 0, 0.1],
  "gemini-3-pro": [2, 12, 0, 0.2],
};

/** Share of an agent's cost per model (a model missing from a day is simply skipped). */
function modelMix(agent: string, dayIndex: number): [string, number][] {
  switch (agent) {
    case "claude":
      return dayIndex < 40
        ? [["claude-opus-4-1", 0.45], ["claude-sonnet-4-5", 0.4], ["claude-haiku-4-5", 0.15]]
        : [["claude-opus-4-5", 0.55], ["claude-sonnet-4-5", 0.35], ["claude-haiku-4-5", 0.1]];
    case "codex": return [["gpt-5-codex", 1]];
    case "gemini": return [["gemini-2.5-pro", 0.7], ["gemini-2.5-flash", 0.3]];
    case "opencode": return [["qwen3-coder", 0.6], ["claude-sonnet-4-5", 0.4]];
    default: return [["gemini-3-pro", 1]];
  }
}

/** Share of a day's cost per agent (claude about 85%). */
const AGENT_SHARE: [string, number, number][] = [
  // agent, share, chance of being used on a given day
  ["claude", 0.85, 1],
  ["codex", 0.10, 0.8],
  ["gemini", 0.065, 0.6],
  ["opencode", 0.05, 0.5],
  ["antigravity", 0.035, 0.4],
];

const PROJECTS = [
  { name: "shop-api", path: "C--Code-shop-api", weight: 5 },
  { name: "mobile-app", path: "C--Code-mobile-app", weight: 4 },
  { name: "docs-site", path: "C--Code-docs-site", weight: 2 },
  { name: "data-pipeline", path: "C--Code-data-pipeline", weight: 3 },
  { name: "landing-page", path: "C--Code-landing-page", weight: 2 },
  { name: "ml-experiments", path: "C--Code-ml-experiments", weight: 2 },
  { name: "admin-console", path: "C--Code-admin-console", weight: 2 },
];

const round = (n: number, d = 4): number => Math.round(n * 10 ** d) / 10 ** d;

interface Tok { input: number; output: number; cacheWrite: number; cacheRead: number; cost: number }

/** Splits a cost over token kinds using the model's prices, so the tokens agree with the cost. */
function tokensFor(model: string, cost: number): Tok {
  const [pi, po, pw, pr] = PRICES[model] ?? [1, 5, 0, 0.1];
  const hasWrite = pw > 0;
  const shares = hasWrite ? [0.08, 0.3, 0.22, 0.4] : [0.2, 0.4, 0, 0.4];
  const t = (share: number, price: number): number => (price > 0 ? Math.round((cost * share * 1e6) / price) : 0);
  return { input: t(shares[0]!, pi), output: t(shares[1]!, po), cacheWrite: t(shares[2]!, pw), cacheRead: t(shares[3]!, pr), cost: round(cost) };
}

const breakdown = (model: string, k: Tok): Obj => ({
  modelName: model, inputTokens: k.input, outputTokens: k.output, cacheCreationTokens: k.cacheWrite, cacheReadTokens: k.cacheRead, cost: k.cost,
});

const sumTok = (list: Tok[]): Tok => list.reduce((s, k) => ({ input: s.input + k.input, output: s.output + k.output, cacheWrite: s.cacheWrite + k.cacheWrite, cacheRead: s.cacheRead + k.cacheRead, cost: round(s.cost + k.cost) }), { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, cost: 0 });

const totalsOf = (k: Tok): Obj => ({
  inputTokens: k.input, outputTokens: k.output, cacheCreationTokens: k.cacheWrite, cacheReadTokens: k.cacheRead,
  totalTokens: k.input + k.output + k.cacheWrite + k.cacheRead, totalCost: k.cost,
});

const pad = (n: number): string => String(n).padStart(2, "0");
const localDay = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hourFloor = (d: Date): Date => new Date(Math.floor(d.getTime() / 3_600_000) * 3_600_000);
const iso = (d: Date): string => d.toISOString();

export interface DemoJson {
  usage: unknown;
  projects: unknown;
  blocks: unknown;
  hours: unknown;
}

/** The four ccusage answers (unified daily+session report, `claude session`, 5-hour blocks, 1-hour blocks). */
export function demoJson(now: Date = new Date(), seed: number = DEMO_SEED): DemoJson {
  const rnd = prng(seed);
  const between = (a: number, b: number): number => a + (b - a) * rnd();
  const pick = <T>(items: { weight: number; item: T }[]): T => {
    let r = rnd() * items.reduce((s, i) => s + i.weight, 0);
    for (const i of items) if ((r -= i.weight) <= 0) return i.item;
    return items[items.length - 1]!.item;
  };
  const uuid = (): string => {
    const h = (n: number): string => Array.from({ length: n }, () => Math.floor(rnd() * 16).toString(16)).join("");
    return `${h(8)}-${h(4)}-4${h(3)}-a${h(3)}-${h(12)}`;
  };

  const daily: Obj[] = [];
  const sessions: Obj[] = [];
  const claudeSessions: Obj[] = [];
  /** Claude cost per local day, kept for the hourly and 5-hour blocks. */
  const claudeByDay: { date: Date; cost: number; opus: number }[] = [];

  for (let i = DEMO_DAYS - 1; i >= 0; i--) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const age = DEMO_DAYS - 1 - i; // 0 = oldest
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    const trend = 0.75 + 0.55 * (age / (DEMO_DAYS - 1));
    const total = Math.min(150, Math.max(20, 80 * trend * (weekend ? 0.38 : 1) * between(0.6, 1.4)));
    const day = localDay(date);
    const agentRows: { agent: string; models: [string, Tok][] }[] = [];

    for (const [agent, share, chance] of AGENT_SHARE) {
      if (agent !== "claude" && rnd() > chance) continue;
      const cost = total * share * (agent === "claude" ? 1 : between(0.6, 1.5));
      const models = modelMix(agent, age).map(([m, f]): [string, Tok] => [m, tokensFor(m, cost * f * between(0.85, 1.15))]);
      agentRows.push({ agent, models });

      // sessions of this agent on this day: split every model's usage over a few sessions
      const count = agent === "claude" ? 2 + Math.floor(rnd() * (weekend ? 2 : 4)) : 1 + Math.floor(rnd() * 2);
      const weights = Array.from({ length: count }, () => 0.3 + rnd());
      const wsum = weights.reduce((a, b) => a + b, 0);
      for (let s = 0; s < count; s++) {
        const f = weights[s]! / wsum;
        const parts = models.map(([m, k]): [string, Tok] => [m, tokensFor(m, k.cost * f)]);
        const id = uuid();
        const startH = 8 + Math.floor(rnd() * 11);
        const last = new Date(date.getFullYear(), date.getMonth(), date.getDate(), startH, Math.floor(rnd() * 60));
        if (last > now) last.setTime(now.getTime() - Math.floor(rnd() * 3_000_000));
        const first = new Date(last.getTime() - Math.floor(between(0.3, 3.2) * 3_600_000));
        sessions.push({
          period: id, agent, ...totalsOf(sumTok(parts.map((p) => p[1]))),
          modelBreakdowns: parts.map(([m, k]) => breakdown(m, k)), metadata: { lastActivity: iso(last) },
        });
        if (agent === "claude") {
          claudeSessions.push({
            sessionId: id, projectPath: pick(PROJECTS.map((p) => ({ weight: p.weight, item: p.path }))),
            firstActivity: iso(first), lastActivity: iso(last), totalCost: sumTok(parts.map((p) => p[1])).cost,
            modelBreakdowns: parts.map(([m, k]) => breakdown(m, k)),
          });
        }
      }
    }

    const all = agentRows.flatMap((r) => r.models.map((m) => m[1]));
    const claude = agentRows.find((r) => r.agent === "claude")!;
    claudeByDay.push({ date, cost: sumTok(claude.models.map((m) => m[1])).cost, opus: claude.models.filter((m) => m[0].includes("opus")).length });
    const merged = new Map<string, Tok[]>();
    for (const r of agentRows) for (const [m, k] of r.models) merged.set(m, [...(merged.get(m) ?? []), k]);
    daily.push({
      period: day, agent: "all", ...totalsOf(sumTok(all)), modelsUsed: [...merged.keys()],
      modelBreakdowns: [...merged].map(([m, ks]) => breakdown(m, sumTok(ks))),
      agents: agentRows.map((r) => ({
        agent: r.agent, ...totalsOf(sumTok(r.models.map((m) => m[1]))), modelsUsed: r.models.map((m) => m[0]),
        modelBreakdowns: r.models.map(([m, k]) => breakdown(m, k)),
      })),
    });
  }

  // Hourly slots (UTC hour starts): working hours of each local day, plus the last three hours up to now.
  interface Slot { start: Date; cost: number; opus: boolean }
  const slots: Slot[] = [];
  const nowHour = hourFloor(now);
  for (const { date, cost, opus } of claudeByDay) {
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    const isToday = localDay(date) === localDay(now);
    const hours = weekend ? [10, 11, 14, 15, 16, 20] : [9, 10, 11, 12, 14, 15, 16, 17, 18, 21];
    const picked = hours.filter(() => rnd() > 0.15);
    const starts = (picked.length > 0 ? picked : [11]).map((h) => hourFloor(new Date(date.getFullYear(), date.getMonth(), date.getDate(), h)));
    const usable = isToday ? starts.filter((s) => s < new Date(nowHour.getTime() - 3 * 3_600_000)) : starts;
    const weights = usable.map(() => 0.4 + rnd());
    const wsum = weights.reduce((a, b) => a + b, 0);
    usable.forEach((start, k) => slots.push({ start, cost: round(cost * 0.9 * (weights[k]! / wsum) * (isToday ? 0.5 : 1)), opus: opus > 0 }));
  }
  // the active stretch: this hour and the two before it
  for (let k = 2; k >= 0; k--) slots.push({ start: new Date(nowHour.getTime() - k * 3_600_000), cost: round(between(2.5, 9) * (k === 0 ? 0.6 : 1)), opus: true });
  slots.sort((a, b) => a.start.getTime() - b.start.getTime());

  const slotBlock = (start: Date, end: Date, parts: Slot[], opts: { active?: boolean; entriesPer?: number } = {}): Obj => {
    const cost = round(parts.reduce((s, p) => s + p.cost, 0), 2);
    const useOpus = parts.some((p) => p.opus);
    const k = sumTok([tokensFor(useOpus ? "claude-opus-4-5" : "claude-sonnet-4-5", cost * 0.7), tokensFor("claude-sonnet-4-5", cost * 0.3)]);
    const total = k.input + k.output + k.cacheWrite + k.cacheRead;
    const entries = Math.max(1, Math.round(cost * (opts.entriesPer ?? 3.2) * between(0.8, 1.2)));
    const lastSlot = parts[parts.length - 1]!.start;
    const elapsedMin = Math.max(20, (now.getTime() - start.getTime()) / 60_000);
    const costPerHour = (cost / elapsedMin) * 60;
    const remaining = Math.max(0, Math.round((end.getTime() - now.getTime()) / 60_000));
    return {
      id: iso(start), startTime: iso(start), endTime: iso(end),
      actualEndTime: opts.active ? iso(now) : iso(new Date(Math.min(end.getTime(), lastSlot.getTime() + 3_600_000))),
      isActive: opts.active === true, isGap: false, entries, costUSD: cost, totalTokens: total,
      tokenCounts: { inputTokens: k.input, outputTokens: k.output, cacheCreationInputTokens: k.cacheWrite, cacheReadInputTokens: k.cacheRead },
      models: useOpus ? ["claude-opus-4-5", "claude-sonnet-4-5"] : ["claude-sonnet-4-5"],
      burnRate: opts.active ? { tokensPerMinute: Math.round(total / elapsedMin), costPerHour: round(costPerHour, 2) } : null,
      projection: opts.active
        ? { totalTokens: Math.round(total + (total / elapsedMin) * remaining), totalCost: round(cost + (costPerHour / 60) * remaining, 2), remainingMinutes: remaining }
        : null,
    };
  };

  // 5-hour blocks: each starts at the first used hour after the previous block ended
  const blocks: Obj[] = [];
  const activeStart = new Date(nowHour.getTime() - 2 * 3_600_000);
  for (let i = 0; i < slots.length; ) {
    const start = slots[i]!.start;
    const isActive = start.getTime() >= activeStart.getTime();
    const end = new Date(isActive ? start.getTime() + 5 * 3_600_000 : Math.min(start.getTime() + 5 * 3_600_000, activeStart.getTime()));
    const parts: Slot[] = [];
    while (i < slots.length && slots[i]!.start < end) parts.push(slots[i++]!);
    blocks.push(slotBlock(start, end, parts, { active: isActive }));
  }
  const cutoff = now.getTime() - 14 * 86_400_000;
  const hours = slots.filter((s) => s.start.getTime() >= cutoff).map((s) => slotBlock(s.start, new Date(s.start.getTime() + 3_600_000), [s], { entriesPer: 4 }));
  for (const h of hours) { (h as Obj).burnRate = null; (h as Obj).projection = null; (h as Obj).isActive = false; }

  return { usage: { daily, session: sessions }, projects: { sessions: claudeSessions, totals: {} }, blocks: { blocks }, hours: { blocks: hours } };
}

/** A stand-in for the ccusage runner that answers from generated data. It never starts ccusage. */
export function createDemoRunner(now: () => Date = () => new Date(), seed: number = DEMO_SEED): CcusageRunner {
  return async (args) => {
    const d = demoJson(now(), seed);
    if (args[0] === "daily") return d.usage;
    if (args[0] === "claude") return d.projects;
    return args.includes("--session-length") ? d.hours : d.blocks;
  };
}
