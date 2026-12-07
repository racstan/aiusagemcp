import { describe, expect, it } from "vitest";
import { DEFAULT_FILTERS, addDays, aggregate, aggregateSessions, bucketOf, costSeries, filterFlat, filterSessions, flattenDaily, previousRange, resolveRange, sortBy, sumFlat, toCsv, weekStart } from "../src/data/filter.js";
import { delta, money, tokens } from "../src/data/format.js";
import { joinProjects, normalizeClaudeSessions, normalizeUsage } from "../src/data/normalize.js";
import { fixture } from "./helpers.js";

const { daily, sessions: raw } = normalizeUsage(fixture("usage.json"));
const sessions = joinProjects(raw, normalizeClaudeSessions(fixture("claude-session.json")));
const flat = flattenDaily(daily);
const all = { from: null, to: null };

describe("dates", () => {
  it("resolves presets", () => {
    expect(resolveRange({ range: "7d", from: "", to: "" }, "2026-12-05")).toEqual({ from: "2026-11-29", to: "2026-12-05" });
    expect(resolveRange({ range: "month", from: "", to: "" }, "2026-12-05")).toEqual({ from: "2026-12-01", to: "2026-12-05" });
    expect(resolveRange({ range: "all", from: "", to: "" }, "2026-12-05")).toEqual(all);
    expect(resolveRange({ range: "custom", from: "2026-01-01", to: "" }, "2026-12-05")).toEqual({ from: "2026-01-01", to: null });
  });
  it("finds the previous equal period", () => {
    expect(previousRange({ from: "2026-12-01", to: "2026-12-07" })).toEqual({ from: "2026-11-24", to: "2026-11-30" });
    expect(previousRange(all)).toBeNull();
  });
  it("buckets by week (Monday) and month", () => {
    expect(weekStart("2026-12-06")).toBe("2026-11-30"); // a Sunday
    expect(weekStart("2026-11-30")).toBe("2026-11-30");
    expect(bucketOf("2026-12-17", "month")).toBe("2026-12-01");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });
});

describe("filtering daily rows", () => {
  it("applies agent and model filters to the same row, exactly", () => {
    const f = { ...DEFAULT_FILTERS, agents: ["claude"], models: ["gpt-test"] };
    expect(filterFlat(flat, f, all)).toEqual([]);
    const g = { ...DEFAULT_FILTERS, agents: ["codex"], models: ["gpt-test"] };
    expect(sumFlat(filterFlat(flat, g, all)).cost).toBeCloseTo(1.9);
  });
  it("applies date range and text", () => {
    expect(sumFlat(filterFlat(flat, DEFAULT_FILTERS, { from: "2026-12-02", to: "2026-12-03" })).cost).toBeCloseTo(9.75);
    expect(filterFlat(flat, { ...DEFAULT_FILTERS, text: "SONNET" }, all)).toHaveLength(2);
  });
  it("aggregates by agent and model, biggest first", () => {
    expect(aggregate(flat, "agent").map((a) => [a.key, +a.cost.toFixed(2)])).toEqual([["claude", 27.9], ["codex", 1.9]]);
    expect(aggregate(flat, "model")[0]!.key).toBe("claude-opus-x");
  });
});

describe("cost series", () => {
  it("fills empty days and orders keys by cost", () => {
    const s = costSeries(flat, "day", "agent", { from: "2026-12-01", to: "2026-12-05" });
    expect(s.points.map((p) => p.bucket)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
    expect(s.points[2]!.total).toBe(0);
    expect(s.keys).toEqual(["claude", "codex"]);
  });
  it("groups weeks and months", () => {
    expect(costSeries(flat, "week", "model", all).points).toHaveLength(1);
    expect(costSeries(flat, "month", "agent", all).points[0]!.bucket).toBe("2026-12-01");
  });
});

describe("sessions", () => {
  it("filters by agent, model, min cost and text", () => {
    expect(filterSessions(sessions, DEFAULT_FILTERS, all)).toHaveLength(3);
    expect(filterSessions(sessions, { ...DEFAULT_FILTERS, agents: ["codex"] }, all)).toHaveLength(1);
    expect(filterSessions(sessions, { ...DEFAULT_FILTERS, models: ["claude-sonnet-x"] }, all)).toHaveLength(1);
    expect(filterSessions(sessions, { ...DEFAULT_FILTERS, minCost: 5 }, all, true)).toHaveLength(1);
    expect(filterSessions(sessions, { ...DEFAULT_FILTERS, minCost: 5 }, all, false)).toHaveLength(3);
    expect(filterSessions(sessions, { ...DEFAULT_FILTERS, text: "beacon" }, all)).toHaveLength(1);
  });
  it("aggregates by project, with unknown for other agents", () => {
    const rows = aggregateSessions(filterSessions(sessions, DEFAULT_FILTERS, all), "project");
    expect(rows.map((r) => r.key)).toEqual(["Atlas", "Beacon-Web", "Unknown"]);
    expect(rows[0]!.sessions).toBe(1);
  });
  it("sorts and exports CSV with escaping", () => {
    expect(sortBy([{ n: "b" }, { n: "a" }], (r) => r.n, "asc").map((r) => r.n)).toEqual(["a", "b"]);
    expect(sortBy([1, 3, 2], (r) => r, "desc")).toEqual([3, 2, 1]);
    expect(toCsv(["a", "b"], [["x,y", 'q"r']])).toBe('a,b\r\n"x,y","q""r"\r\n');
  });
});

describe("format", () => {
  it("formats money, tokens and deltas", () => {
    expect(money(1234.5)).toBe("$1,234.50");
    expect(tokens(5_600_000)).toBe("5.6M");
    expect(tokens(712_000)).toBe("712K");
    expect(tokens(999)).toBe("999");
    expect(delta(150, 100)).toEqual({ text: "+50%", sign: "up" });
    expect(delta(0, 0)).toBeNull();
  });
});
