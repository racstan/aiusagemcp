import { describe, expect, it } from "vitest";
import { parseArgs } from "../src/args.js";
import { createDemoRunner, demoJson, DEMO_DAYS } from "../src/data/demo.js";
import { joinProjects, normalizeBlocks, normalizeClaudeSessions, normalizeUsage } from "../src/data/normalize.js";
import { createStore } from "../src/data/store.js";

const NOW = new Date("2026-12-05T14:30:00");

describe("demo data", () => {
  const d = demoJson(NOW, 7);
  const { daily, sessions } = normalizeUsage(d.usage);
  const cost = (rows: typeof daily, agent?: string): number =>
    rows.reduce((s, r) => s + r.agents.filter((a) => !agent || a.agent === agent).reduce((t, a) => t + a.models.reduce((u, m) => u + m.cost, 0), 0), 0);

  it("is accepted by the normalisers and spans about 120 days", () => {
    expect(daily).toHaveLength(DEMO_DAYS);
    expect(daily.at(-1)!.date).toBe("2026-12-05");
    expect(normalizeClaudeSessions(d.projects).size).toBeGreaterThan(100);
    expect(normalizeBlocks(d.blocks).some((b) => b.isActive)).toBe(true);
    expect(normalizeBlocks(d.hours).length).toBeGreaterThan(40);
  });
  it("is deterministic for a seed and now, and differs between seeds", () => {
    expect(JSON.stringify(demoJson(NOW, 7))).toBe(JSON.stringify(d));
    expect(JSON.stringify(demoJson(NOW, 8))).not.toBe(JSON.stringify(d));
  });
  it("has the agents, a claude majority and sensible daily costs", () => {
    const agents = new Set(daily.flatMap((r) => r.agents.map((a) => a.agent)));
    expect([...agents].sort()).toEqual(["antigravity", "claude", "codex", "gemini", "opencode"]);
    expect(cost(daily, "claude") / cost(daily)).toBeGreaterThan(0.8);
    for (const r of daily) expect(cost([r])).toBeGreaterThan(10), expect(cost([r])).toBeLessThan(200);
  });
  it("adds up: sessions equal days, top-level totals equal agent totals", () => {
    const sessionCost = sessions.reduce((s, x) => s + x.models.reduce((t, m) => t + m.cost, 0), 0);
    expect(sessionCost).toBeCloseTo(cost(daily), 0);
    const raw = (d.usage as { daily: { totalCost: number; agents: { totalCost: number }[] }[] }).daily;
    for (const r of raw) expect(r.totalCost).toBeCloseTo(r.agents.reduce((s, a) => s + a.totalCost, 0), 1);
  });
  it("names every claude session's project", () => {
    const joined = joinProjects(sessions, normalizeClaudeSessions(d.projects));
    const names = new Set(joined.filter((s) => s.agent === "claude").map((s) => s.project));
    expect(names.has(null)).toBe(false);
    expect(names.size).toBeGreaterThanOrEqual(6);
    expect(names.has("shop-api")).toBe(true);
  });
  it("feeds a store through the runner without running ccusage", async () => {
    const store = createStore({ runner: createDemoRunner(() => NOW, 7), now: () => NOW });
    const r = await store.refresh();
    expect(r.errors).toEqual([]);
    expect(r.data.daily).toHaveLength(DEMO_DAYS);
  });
});

describe("--demo flag", () => {
  it("parses", () => {
    expect(parseArgs(["--demo"]).demo).toBe(true);
    expect(parseArgs(["summary", "--demo"])).toMatchObject({ command: "summary", demo: true });
    expect(parseArgs([]).demo).toBe(false);
  });
});
