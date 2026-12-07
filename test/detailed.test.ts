// Window and hourly aggregation rules of the Detailed usage page. Runs in India time (+05:30) to cover the half-hour edge.
process.env.TZ = "Asia/Kolkata";
import { describe, expect, it } from "vitest";
import { DEFAULT_DETAIL, bucketInWindow, buildDetailed, hasFractionalOffset, resolveWindow, toLocalInput } from "../src/data/detailed.js";
import { flattenDaily } from "../src/data/filter.js";
import { normalizeBlocks, normalizeUsage } from "../src/data/normalize.js";
import { fixture } from "./helpers.js";

// 2026-12-05 12:30 India time = 07:00Z
const NOW = new Date("2026-12-05T07:00:00.000Z");
const hours = normalizeBlocks(fixture("hours.json")).filter((b) => !b.isGap);
const flat = flattenDaily(normalizeUsage(fixture("usage.json")).daily);
const noFilters = { agents: [], models: [], text: "" };
const iso = (d: Date) => d.toISOString();

describe("time zone", () => {
  it("is India time here", () => {
    expect(new Date(NOW).getTimezoneOffset()).toBe(-330);
    expect(hasFractionalOffset(NOW)).toBe(true);
    expect(hasFractionalOffset(new Date("2026-12-05T07:00:00Z"))).toBe(true);
  });
});

describe("resolveWindow", () => {
  it("1 day is since 00:00 yesterday, not a rolling 24 hours", () => {
    const w = resolveWindow(DEFAULT_DETAIL, NOW)!;
    expect(iso(w.from)).toBe("2026-12-03T18:30:00.000Z"); // 2026-12-04 00:00 IST
    expect(w.to).toBe(NOW);
    expect(w.days).toEqual({ from: "2026-12-04", to: "2026-12-05" });
    expect(NOW.getTime() - w.from.getTime()).toBeGreaterThan(24 * 3_600_000);
  });
  it("today, this week (Monday) and this month start at midnight", () => {
    expect(iso(resolveWindow({ ...DEFAULT_DETAIL, preset: "today" }, NOW)!.from)).toBe("2026-12-04T18:30:00.000Z");
    const week = resolveWindow({ ...DEFAULT_DETAIL, preset: "week" }, NOW)!; // 5 Dec 2026 is a Saturday
    expect(week.days).toEqual({ from: "2026-11-30", to: "2026-12-05" });
    expect(iso(week.from)).toBe("2026-11-29T18:30:00.000Z");
    const month = resolveWindow({ ...DEFAULT_DETAIL, preset: "month" }, NOW)!;
    expect(month.days).toEqual({ from: "2026-12-01", to: "2026-12-05" });
  });
  it("5 and 12 hours roll back from now and carry no whole days", () => {
    const five = resolveWindow({ ...DEFAULT_DETAIL, preset: "5h" }, NOW)!;
    expect(iso(five.from)).toBe("2026-12-05T02:00:00.000Z");
    expect(five.days).toBeNull();
    expect(iso(resolveWindow({ ...DEFAULT_DETAIL, preset: "12h" }, NOW)!.from)).toBe("2026-12-04T19:00:00.000Z");
  });
  it("custom: whole days when 00:00 to 23:59, partial otherwise, null when empty or backwards", () => {
    const c = (from: string, to: string) => resolveWindow({ preset: "custom", from, to }, NOW);
    expect(c("2026-12-01T00:00", "2026-12-03T23:59")!.days).toEqual({ from: "2026-12-01", to: "2026-12-03" });
    expect(c("2026-12-01T00:00", "2026-12-04T00:00")!.days).toEqual({ from: "2026-12-01", to: "2026-12-03" });
    expect(c("2026-12-01T09:00", "2026-12-03T23:59")!.days).toBeNull();
    expect(c("2026-12-01T00:00", "2026-12-03T10:00")!.days).toBeNull();
    expect(c("", "")).toBeNull();
    expect(c("2026-12-03T10:00", "2026-12-03T09:00")).toBeNull();
    expect(toLocalInput(new Date(2026, 11, 5, 9, 5))).toBe("2026-12-05T09:05");
  });
});

describe("hourly buckets in a window", () => {
  it("counts an hour that overlaps the window, so an edge hour may start 30 minutes early", () => {
    const w = resolveWindow(DEFAULT_DETAIL, NOW)!; // from 18:30Z
    expect(bucketInWindow("2026-12-03T18:00:00.000Z", w)).toBe(true); // 18:00Z-19:00Z overlaps 18:30Z
    expect(bucketInWindow("2026-12-03T17:00:00.000Z", w)).toBe(false);
    expect(bucketInWindow("2026-12-05T07:00:00.000Z", w)).toBe(false); // starts exactly at now
    expect(bucketInWindow("2026-12-05T06:00:00.000Z", w)).toBe(true);
  });
});

describe("buildDetailed", () => {
  it("1 day: Claude hours since yesterday midnight plus other agents' daily totals", () => {
    const w = resolveWindow(DEFAULT_DETAIL, NOW)!;
    const r = buildDetailed({ hours, flat, window: w, filters: noFilters });
    expect(r.rows.map((x) => x.start)).toEqual(["2026-12-03T18:00:00.000Z", "2026-12-04T08:00:00.000Z", "2026-12-04T13:00:00.000Z", "2026-12-05T06:00:00.000Z"]);
    const codex = flat.filter((x) => x.agent !== "claude" && x.date >= "2026-12-04");
    const codexCost = codex.reduce((a, x) => a + x.cost, 0);
    expect(codexCost).toBeGreaterThan(0);
    expect(r.other?.cost).toBeCloseTo(codexCost, 6);
    expect(r.totals.cost).toBeCloseTo(1 + 2.5 + 0.75 + 3 + codexCost, 6);
    expect(r.totals.total).toBe(r.rows.reduce((a, x) => a + x.tokens.total, 0) + (r.other?.total ?? 0));
    expect(r.otherSkipped).toBe(false);
    expect(r.chart).toHaveLength(37); // 18:00Z on the 3rd up to the 06:00Z hour... through the hour before now
    expect(r.chart[0]!.bucket).toBe("2026-12-03T18:00:00.000Z");
    expect(r.chart.at(-1)!.bucket).toBe("2026-12-05T06:00:00.000Z");
    expect(r.chart.find((p) => p.bucket === "2026-12-04T10:00:00.000Z")!.total).toBe(0);
  });
  it("5 hours: rolling, no other agents, but says they were skipped", () => {
    const w = resolveWindow({ ...DEFAULT_DETAIL, preset: "5h" }, NOW)!; // from 02:00Z
    const r = buildDetailed({ hours, flat, window: w, filters: noFilters });
    expect(r.rows.map((x) => x.start)).toEqual(["2026-12-05T06:00:00.000Z"]);
    expect(r.other).toBeNull();
    expect(r.otherSkipped).toBe(true);
    expect(r.totals.cost).toBe(3);
  });
  it("applies the model and agent filters", () => {
    const w = resolveWindow(DEFAULT_DETAIL, NOW)!;
    const haiku = buildDetailed({ hours, flat, window: w, filters: { ...noFilters, models: ["claude-haiku-x"] } });
    expect(haiku.rows).toHaveLength(2);
    const codexOnly = buildDetailed({ hours, flat, window: w, filters: { ...noFilters, agents: ["codex"] } });
    expect(codexOnly.rows).toHaveLength(0);
    expect(codexOnly.other?.cost).toBeGreaterThan(0);
  });
  it("shows no other-agents row when the window has none", () => {
    const w = resolveWindow({ preset: "custom", from: "2026-12-02T00:00", to: "2026-12-03T23:59" }, NOW)!;
    const r = buildDetailed({ hours, flat, window: w, filters: noFilters });
    expect(r.other).toBeNull();
    expect(r.otherSkipped).toBe(false);
    expect(r.rows).toHaveLength(1);
  });
});
