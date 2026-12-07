import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { normalizeUsage } from "../src/data/normalize.js";
import type { UsageData } from "../src/data/types.js";
import { configDir, createCacheStore, createConfigStore } from "../src/limits/config.js";
import { DEFAULT_SETTINGS, type Limit, type LimitSettings, hookText, limitStatuses, limitsToNotify, newLimitId, notificationText, parseSettings, periodStart } from "../src/limits/limits.js";
import { createLimitMonitor } from "../src/limits/monitor.js";
import { notificationOptions } from "../src/limits/notify.js";
import { fixture } from "./helpers.js";

const { daily } = normalizeUsage(fixture("usage.json"));
const data: UsageData = { daily, sessions: [], blocks: [], hours: [] };
// In the fixture, 2026-12-04 costs $4.20 and the week and month to that day $29.80.
const TODAY = "2026-12-04";
const lim = (p: Partial<Limit>): Limit => ({ id: "x", period: "day", metric: "cost", amount: 1, enabled: true, ...p });
const settings = (limits: Limit[], notifications = true): LimitSettings => ({ notifications, checkIntervalMinutes: 5, agentHook: true, limits });

describe("limit status", () => {
  it("finds the period start", () => {
    expect(periodStart("day", TODAY)).toBe(TODAY);
    expect(periodStart("week", TODAY)).toBe("2026-11-30"); // a Monday
    expect(periodStart("month", TODAY)).toBe("2026-12-01");
  });
  it("sums cost and tokens over the period", () => {
    const [d, m, t] = limitStatuses(data, settings([lim({ id: "d", amount: 5 }), lim({ id: "m", period: "month", amount: 20 }), lim({ id: "t", metric: "tokens", amount: 1e12 })]), TODAY);
    expect(d!.used).toBeCloseTo(4.2);
    expect(d!.over).toBe(false);
    expect(d!.ratio).toBeCloseTo(0.84);
    expect(m!.used).toBeCloseTo(29.8);
    expect(m!.over).toBe(true);
    expect(t!.used).toBeGreaterThan(0);
    expect(t!.over).toBe(false);
  });
  it("counts reaching the amount exactly as over", () => {
    const [s] = limitStatuses(data, settings([lim({ amount: 4.2 })]), TODAY);
    expect(s!.used).toBeGreaterThanOrEqual(4.2 - 1e-9);
  });
});

describe("once per period", () => {
  const over = limitStatuses(data, settings([lim({ id: "m", period: "month", amount: 20 })]), TODAY);

  it("notifies the first time a limit is crossed and records the period", () => {
    const r = limitsToNotify(over, {});
    expect(r.notify.map((s) => s.limit.id)).toEqual(["m"]);
    expect(r.fired).toEqual({ m: { period: "2026-12-01", amount: 20 } });
  });
  it("stays quiet for the rest of the period", () => {
    const first = limitsToNotify(over, {});
    const second = limitsToNotify(over, first.fired);
    expect(second.notify).toEqual([]);
    expect(second.fired).toEqual(first.fired);
  });
  it("notifies again in the next period", () => {
    const next = limitStatuses(data, settings([lim({ id: "m", period: "month", amount: 1 })]), "2027-01-15");
    // no usage in January in the fixture: not over, and the old record is dropped
    expect(limitsToNotify(next, { m: { period: "2026-12-01", amount: 1 } })).toEqual({ notify: [], fired: {} });
    const dec = limitStatuses(data, settings([lim({ id: "m", period: "month", amount: 1 })]), TODAY);
    expect(limitsToNotify(dec, { m: { period: "2026-11-01", amount: 1 } }).notify).toHaveLength(1);
  });
  it("notifies again when the amount changes", () => {
    const changed = limitStatuses(data, settings([lim({ id: "m", period: "month", amount: 25 })]), TODAY);
    expect(limitsToNotify(changed, { m: { period: "2026-12-01", amount: 20 } }).notify).toHaveLength(1);
  });
  it("skips limits that are off or not reached", () => {
    const s = limitStatuses(data, settings([lim({ id: "off", period: "month", amount: 1, enabled: false }), lim({ id: "low", amount: 100 })]), TODAY);
    expect(limitsToNotify(s, {})).toEqual({ notify: [], fired: {} });
  });
  it("writes a readable notification", () => {
    const t = notificationText(over[0]!);
    expect(t.title).toBe("Monthly cost limit reached");
    expect(t.message).toContain("$29.80");
    expect(t.message).toContain("$20.00");
  });
});

describe("settings", () => {
  it("validates input", () => {
    expect(parseSettings({ limits: [{ id: "a", period: "day", metric: "cost", amount: 5 }] })).toEqual(settings([lim({ id: "a", amount: 5 })]));
    expect(parseSettings({ limits: [{ id: "a", period: "year", metric: "cost", amount: 5 }] })).toMatch(/period/);
    expect(parseSettings({ limits: [{ id: "a", period: "day", metric: "cost", amount: -1 }] })).toMatch(/amount/);
    expect(parseSettings({ limits: [lim({ id: "a" }), lim({ id: "a" })] })).toMatch(/Two limits/);
    expect(parseSettings({ notifications: "yes" })).toMatch(/notifications/);
  });
  it("reads the check interval and the Claude Code hook switch, with defaults for old files", () => {
    expect(parseSettings({ limits: [] })).toMatchObject({ checkIntervalMinutes: 5, agentHook: true });
    expect(parseSettings({ notifications: false })).toEqual({ notifications: false, checkIntervalMinutes: 5, agentHook: true, limits: [] });
    expect(parseSettings({ checkIntervalMinutes: 1, agentHook: false })).toMatchObject({ checkIntervalMinutes: 1, agentHook: false });
    expect(parseSettings({ checkIntervalMinutes: 1440 })).toMatchObject({ checkIntervalMinutes: 1440 });
    for (const bad of [0, 1441, 2.5, -3, "5", NaN]) expect(parseSettings({ checkIntervalMinutes: bad })).toMatch(/checkIntervalMinutes/);
    expect(parseSettings({ agentHook: "yes" })).toMatch(/agentHook/);
  });
  it("writes the hook message for the user", () => {
    const [m] = limitStatuses(data, settings([lim({ id: "m", period: "month", amount: 20 })]), TODAY);
    expect(hookText(m!)).toBe("aiusagemcp: you have used $29.80 this month, over your monthly limit of $20.00.");
    const [t] = limitStatuses(data, settings([lim({ id: "t", metric: "tokens", amount: 1 })]), TODAY);
    expect(hookText(t!)).toMatch(/^aiusagemcp: you have used .* tokens today, over your daily token limit of 1 tokens[.]$/);
  });
  it("makes unique ids", () => {
    expect(newLimitId([], "month", "cost")).toBe("month-cost");
    expect(newLimitId([lim({ id: "month-cost" }), lim({ id: "month-cost-2" })], "month", "cost")).toBe("month-cost-3");
  });
  it("picks the config folder per platform", () => {
    expect(configDir({ AIUSAGEMCP_CONFIG_DIR: "/x" }, "linux", "/h")).toBe("/x");
    expect(configDir({ APPDATA: "C:\\A" }, "win32", "C:\\h")).toBe(join("C:\\A", "aiusagemcp"));
    expect(configDir({}, "darwin", "/h")).toBe(join("/h", "Library", "Application Support", "aiusagemcp"));
    expect(configDir({ XDG_CONFIG_HOME: "/c" }, "linux", "/h")).toBe(join("/c", "aiusagemcp"));
    expect(configDir({}, "linux", "/h")).toBe(join("/h", ".config", "aiusagemcp"));
  });
  it("saves and reads the file, and falls back on a broken one", () => {
    const dir = mkdtempSync(join(tmpdir(), "aium-"));
    const c = createConfigStore(dir);
    expect(c.read()).toEqual({ settings: DEFAULT_SETTINGS, fired: {}, hookFired: {} });
    c.saveSettings(settings([lim({ id: "a" })], false));
    c.saveFired({ a: { period: TODAY, amount: 1 }, gone: { period: TODAY, amount: 1 } });
    expect(c.read().settings).toEqual(settings([lim({ id: "a" })], false));
    // saving settings drops the records of removed limits
    c.saveSettings(settings([lim({ id: "a" })]));
    expect(c.read().fired).toEqual({ a: { period: TODAY, amount: 1 } });
    // the hook's record is separate, and is kept or dropped the same way
    c.saveHookFired("claude", { a: { period: TODAY, amount: 1 }, gone: { period: TODAY, amount: 1 } });
    c.saveHookFired("codex", { a: { period: TODAY, amount: 2 } });
    c.saveSettings(settings([lim({ id: "a" })]));
    expect(c.read().hookFired).toEqual({ claude: { a: { period: TODAY, amount: 1 } }, codex: { a: { period: TODAY, amount: 2 } } });
    expect(c.read().fired).toEqual({ a: { period: TODAY, amount: 1 } });
    expect(JSON.parse(readFileSync(c.path, "utf8"))).toMatchObject({ notifications: true, checkIntervalMinutes: 5, agentHook: true });
    // the old flat record (before other agents) is claude's; the old key claudeCodeHook is still read
    writeFileSync(c.path, JSON.stringify({ claudeCodeHook: false, limits: [], hookFired: { a: { period: TODAY, amount: 1 } } }));
    expect(c.read().hookFired).toEqual({ claude: { a: { period: TODAY, amount: 1 } } });
    expect(c.read().settings.agentHook).toBe(false);
    writeFileSync(c.path, "{not json");
    expect(c.read().settings.limits).toEqual([]);
  });
});

describe("monitor", () => {
  const setup = (notifications = true) => {
    const config = createConfigStore(mkdtempSync(join(tmpdir(), "aium-")));
    config.saveSettings(settings([lim({ id: "m", period: "month", amount: 20 }), lim({ id: "d", amount: 100 })], notifications));
    const notify = vi.fn(async () => ({ ok: true }));
    const monitor = createLimitMonitor({ config, notify, now: () => new Date(2026, 11, 4, 12) });
    return { config, notify, monitor };
  };
  it("notifies once and remembers it in the file", async () => {
    const { config, notify, monitor } = setup();
    expect((await monitor.check(data)).map((s) => s.limit.id)).toEqual(["m"]);
    expect(await monitor.check(data)).toEqual([]);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]).toEqual(["Monthly cost limit reached", expect.stringContaining("$29.80")]);
    // a second process reading the same file stays quiet too
    const other = vi.fn(async () => ({ ok: true }));
    await createLimitMonitor({ config, notify: other, now: () => new Date(2026, 11, 4, 18) }).check(data);
    expect(other).not.toHaveBeenCalled();
  });
  it("records but does not notify while notifications are off", async () => {
    const { config, notify, monitor } = setup(false);
    await monitor.check(data);
    expect(notify).not.toHaveBeenCalled();
    expect(config.read().fired).toHaveProperty("m");
  });
});

describe("usage cache", () => {
  it("is written by the monitor after each check, with the time the usage was read", async () => {
    const dir = mkdtempSync(join(tmpdir(), "aium-"));
    const config = createConfigStore(dir);
    const cache = createCacheStore(dir);
    expect(cache.read()).toBeNull();
    config.saveSettings(settings([lim({ id: "m", period: "month", amount: 20 })]));
    const monitor = createLimitMonitor({ config, cache, notify: async () => ({ ok: true }), now: () => new Date(2026, 11, 4, 12) });
    await monitor.check(data, "2026-12-04T10:00:00.000Z");
    expect(cache.read()).toMatchObject({ updatedAt: "2026-12-04T10:00:00.000Z", statuses: [{ limit: { id: "m" }, over: true, periodStart: "2026-12-01" }] });
    writeFileSync(cache.path, "{broken");
    expect(cache.read()).toBeNull();
  });
});

describe("notificationOptions", () => {
  it("names the app in the Windows header instead of the title", () => {
    const o = notificationOptions("Daily cost limit reached", "msg", "win32", "/icon.png");
    expect(o).toMatchObject({ title: "Daily cost limit reached", appID: "aiusagemcp", icon: "/icon.png" });
  });
  it("puts the app name in the title elsewhere, and leaves out a missing icon", () => {
    const o = notificationOptions("Daily cost limit reached", "msg", "darwin", null);
    expect(o.title).toBe("aiusagemcp: Daily cost limit reached");
    expect(o).not.toHaveProperty("appID");
    expect(o).not.toHaveProperty("icon");
  });
});
