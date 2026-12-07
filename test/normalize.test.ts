import { describe, expect, it } from "vitest";
import { joinProjects, normalizeBlocks, normalizeClaudeSessions, normalizeUsage, projectNames } from "../src/data/normalize.js";
import { ccusageArgs, createStore } from "../src/data/store.js";
import { fakeRunner, fixture } from "./helpers.js";

describe("normalizeUsage", () => {
  const { daily, sessions } = normalizeUsage(fixture("usage.json"));
  it("reads days per agent and model", () => {
    expect(daily.map((d) => d.date)).toEqual(["2026-12-01", "2026-12-02", "2026-12-04"]);
    expect(daily[0]!.agents.map((a) => a.agent)).toEqual(["claude", "codex"]);
    expect(daily[0]!.agents[0]!.models[0]).toMatchObject({ model: "claude-opus-x", input: 1000, output: 5000, cacheWrite: 20000, cacheRead: 400000, cost: 12.5 });
  });
  it("reads sessions with their agent and last activity", () => {
    expect(sessions).toHaveLength(3);
    expect(sessions[2]).toMatchObject({ agent: "codex", project: null, last: "2026-12-01T11:00:00.000Z" });
  });
  it("survives garbage", () => {
    expect(normalizeUsage(null)).toEqual({ daily: [], sessions: [] });
    expect(normalizeUsage({ daily: [{ period: "2026-01-01", agents: [{ modelBreakdowns: [{}] }] }] }).daily[0]!.agents[0]!.models[0]).toMatchObject({ model: "unknown", cost: 0 });
  });
});

describe("projects", () => {
  it("strips drive, known folders and shared prefixes", () => {
    const m = projectNames(["C--Programming-Atlas", "C--Programming-Beacon-Web"]);
    expect(m.get("C--Programming-Atlas")).toBe("Atlas");
    expect(m.get("C--Programming-Beacon-Web")).toBe("Beacon-Web");
    expect(projectNames(["C--Users-sam-code-tool"]).get("C--Users-sam-code-tool")).toBe("tool");
  });
  it("folds Claude worktrees into their project", () => {
    const m = projectNames(["C--Programming-Shopfront", "C--Programming-Shopfront-claude-worktrees-platform-presets-e618c3"]);
    expect([...m.values()]).toEqual(["Shopfront", "Shopfront"]);
  });
  it("strips a prefix shared by every project", () => {
    const m = projectNames(["C--Stuff-acme-api", "C--Stuff-acme-web"]);
    expect([...m.values()]).toEqual(["api", "web"]);
  });
  it("joins by session id and leaves other agents without a project", () => {
    const { sessions } = normalizeUsage(fixture("usage.json"));
    const joined = joinProjects(sessions, normalizeClaudeSessions(fixture("claude-session.json")));
    expect(joined.map((s) => s.project)).toEqual(["Atlas", "Beacon-Web", null]);
    expect(joined[0]!.first).toBe("2026-12-01T08:00:00.000Z");
  });
});

describe("normalizeBlocks", () => {
  const blocks = normalizeBlocks(fixture("blocks.json"));
  it("keeps gaps flagged and the active block's burn rate", () => {
    expect(blocks.map((b) => b.isGap)).toEqual([false, true, false]);
    expect(blocks[2]).toMatchObject({ isActive: true, cost: 3.4, burnRate: { costPerHour: 2.5 }, projection: { remainingMinutes: 120 } });
    expect(blocks[0]!.tokens.total).toBe(500000);
  });
});

describe("store", () => {
  it("builds the ccusage arguments", () => {
    expect(ccusageArgs({ offline: true, since: "2026-01-31" }).usage).toEqual(["daily", "--json", "--sections", "daily,session", "--by-agent", "--since", "20260131", "--offline"]);
    expect(ccusageArgs({}).blocks).toEqual(["blocks", "--json"]);
    expect(ccusageArgs({ offline: true, since: "2026-01-31" }).hours).toEqual(["blocks", "--json", "--session-length", "1", "--since", "20260131", "--offline"]);
  });
  it("loads everything and joins projects", async () => {
    const store = createStore({ runner: fakeRunner(), now: () => new Date("2026-12-05T00:00:00Z") });
    expect(store.get().loaded).toBe(false);
    const r = await store.refresh();
    expect(r.loaded).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.updatedAt).toBe("2026-12-05T00:00:00.000Z");
    expect(r.data.sessions[0]!.project).toBe("Atlas");
    expect(r.data.hours.map((h) => h.id)).toEqual(["2026-12-03T18:00:00.000Z", "2026-12-04T08:00:00.000Z", "2026-12-04T13:00:00.000Z", "2026-12-05T06:00:00.000Z"]);
  });
  it("keeps working when one source fails, and keeps the last good data", async () => {
    const store = createStore({ runner: fakeRunner(["projects"]) });
    const r = await store.refresh();
    expect(r.errors.map((e) => e.source)).toEqual(["projects"]);
    expect(r.data.daily).toHaveLength(3);
    expect(r.data.sessions[0]!.project).toBeNull();
    let n = 0;
    const ok = fakeRunner();
    const store2 = createStore({ runner: (a) => (n++ >= 4 ? Promise.reject(new Error("later failure")) : ok(a)) });
    await store2.refresh();
    const again = await store2.refresh();
    expect(again.errors).toHaveLength(4);
    expect(again.data.daily).toHaveLength(3);
  });
  it("shares one refresh between concurrent callers", async () => {
    const runner = fakeRunner();
    const store = createStore({ runner });
    await Promise.all([store.refresh(), store.refresh()]);
    expect(runner.calls).toHaveLength(4);
  });
});
