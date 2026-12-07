import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeUsage } from "../src/data/normalize.js";
import { createStore } from "../src/data/store.js";
import type { UsageData } from "../src/data/types.js";
import { type Refresh, runHook } from "../src/hook.js";
import { HOOK_COMMAND, claudeSettingsPath, hasGlobalCommand, hookCommand, installHook, isHookInstalled, uninstallHook } from "../src/hookInstall.js";
import { createCacheStore, createConfigStore } from "../src/limits/config.js";
import { type Limit, limitStatuses } from "../src/limits/limits.js";
import { fakeRunner, fixture } from "./helpers.js";

const { daily } = normalizeUsage(fixture("usage.json"));
const data: UsageData = { daily, sessions: [], blocks: [], hours: [] };
// In the fixture, 2026-12-04 costs $4.20 and the month to that day $29.80.
const NOW = new Date(2026, 11, 4, 12);
const lim = (p: Partial<Limit> = {}): Limit => ({ id: "m", period: "month", metric: "cost", amount: 20, enabled: true, ...p });
const tmp = () => mkdtempSync(join(tmpdir(), "aium-hook-"));

function setup(opts: { limits?: Limit[]; agentHook?: boolean; checkIntervalMinutes?: number; cacheAgeMs?: number | null } = {}) {
  const dir = tmp();
  const config = createConfigStore(dir);
  const cache = createCacheStore(dir);
  const settings = { notifications: true, checkIntervalMinutes: opts.checkIntervalMinutes ?? 5, agentHook: opts.agentHook ?? true, limits: opts.limits ?? [lim()] };
  config.saveSettings(settings);
  if (opts.cacheAgeMs !== null) cache.write({ updatedAt: new Date(NOW.getTime() - (opts.cacheAgeMs ?? 60_000)).toISOString(), statuses: limitStatuses(data, settings, "2026-12-04") });
  const refresh = vi.fn<Refresh>(async () => data);
  const run = (budgetMs?: number) => runHook({ config, cache, refresh, now: () => NOW, ...(budgetMs ? { budgetMs } : {}) });
  return { config, cache, refresh, run };
}

describe("hook output", () => {
  it("tells the user and Claude when a limit is over, in the documented format", async () => {
    const { run, refresh } = setup();
    const out = JSON.parse((await run())!);
    expect(out).toEqual({
      systemMessage: "aiusagemcp: you have used $29.80 this month, over your monthly limit of $20.00.",
      hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: expect.stringContaining("you have used $29.80 this month") },
    });
    expect(refresh).not.toHaveBeenCalled(); // the fresh cache was enough
  });
  it("says nothing when under the limit, and when the limit is off", async () => {
    expect(await setup({ limits: [lim({ amount: 100 })] }).run()).toBeNull();
    expect(await setup({ limits: [lim({ enabled: false })] }).run()).toBeNull();
    expect(await setup({ limits: [] }).run()).toBeNull();
  });
  it("says nothing when the hook switch is off", async () => {
    const { run, refresh, config } = setup({ agentHook: false });
    expect(await run()).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
    expect(config.read().hookFired).toEqual({});
  });
  it("tells once per period and keeps its own record apart from the notification's", async () => {
    const { run, config } = setup();
    expect(await run()).not.toBeNull();
    expect(config.read().hookFired).toEqual({ claude: { m: { period: "2026-12-01", amount: 20 } } });
    expect(config.read().fired).toEqual({});
    expect(await run()).toBeNull();
    // a notification already shown does not stop the hook message
    const other = setup();
    other.config.saveFired({ m: { period: "2026-12-01", amount: 20 } });
    expect(await other.run()).not.toBeNull();
  });
  it("tells again when the amount changes", async () => {
    const { run, config, cache } = setup();
    await run();
    const next = { ...config.read().settings, limits: [lim({ amount: 25 })] };
    config.saveSettings(next);
    cache.write({ updatedAt: NOW.toISOString(), statuses: limitStatuses(data, next, "2026-12-04") });
    expect(await run()).not.toBeNull();
  });
  it("lists every limit that is over", async () => {
    const { run } = setup({ limits: [lim(), lim({ id: "d", period: "day", amount: 4 })] });
    expect(JSON.parse((await run())!).systemMessage.split("\n")).toHaveLength(2);
  });
});

describe("hook cache", () => {
  it("uses a cache newer than the check interval", async () => {
    const { run, refresh } = setup({ checkIntervalMinutes: 5, cacheAgeMs: 4 * 60_000 });
    expect(await run()).not.toBeNull();
    expect(refresh).not.toHaveBeenCalled();
  });
  it("refreshes an older cache itself and saves the result", async () => {
    const { run, refresh, cache } = setup({ checkIntervalMinutes: 5, cacheAgeMs: 30 * 60_000 });
    expect(await run()).not.toBeNull();
    expect(refresh).toHaveBeenCalledWith("2026-12-01");
    expect(cache.read()!.updatedAt).toBe(NOW.toISOString());
  });
  it("a longer interval keeps the same cache fresh", async () => {
    const { run, refresh } = setup({ checkIntervalMinutes: 60, cacheAgeMs: 30 * 60_000 });
    await run();
    expect(refresh).not.toHaveBeenCalled();
  });
  it("refreshes when there is no cache, or when it does not cover the limits", async () => {
    const none = setup({ cacheAgeMs: null });
    expect(await none.run()).not.toBeNull();
    expect(none.refresh).toHaveBeenCalledOnce();
    // a limit edited after the cache was written
    const edited = setup();
    edited.config.saveSettings({ ...edited.config.read().settings, limits: [lim({ amount: 25 })] });
    await edited.run();
    expect(edited.refresh).toHaveBeenCalledOnce();
  });
  it("uses the stale cache when the refresh fails, and says nothing when there is none", async () => {
    const stale = setup({ cacheAgeMs: 30 * 60_000 });
    stale.refresh.mockRejectedValue(new Error("ccusage failed"));
    expect(await stale.run()).not.toBeNull();
    const none = setup({ cacheAgeMs: null });
    none.refresh.mockRejectedValue(new Error("ccusage failed"));
    expect(await none.run()).toBeNull();
  });
  it("gives up quietly when the refresh hangs", async () => {
    const none = setup({ cacheAgeMs: null });
    none.refresh.mockReturnValue(new Promise(() => {}));
    const t = Date.now();
    expect(await none.run(100)).toBeNull();
    expect(Date.now() - t).toBeLessThan(2000);
  });
  it("never throws, even on a broken settings folder", async () => {
    const dir = tmp();
    writeFileSync(join(dir, "settings.json"), "{broken");
    writeFileSync(join(dir, "usage-cache.json"), "[1");
    expect(await runHook({ config: createConfigStore(dir), cache: createCacheStore(dir), refresh: async () => data, now: () => NOW })).toBeNull();
  });
});

describe("installing the hook", () => {
  const entry = (command: string) => ({ hooks: [{ type: "command", command }] });
  const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));

  it("creates the file when there is none", () => {
    const p = join(tmp(), "claude", "settings.json");
    expect(isHookInstalled(p)).toBe(false);
    expect(installHook(p, "claude", "npx -y aiusagewebmcp hook --agent claude")).toMatchObject({ ok: true, changed: true });
    expect(read(p).hooks.UserPromptSubmit).toEqual([{ hooks: [{ type: "command", command: "npx -y aiusagewebmcp hook --agent claude", timeout: 20 }] }]);
    expect(isHookInstalled(p)).toBe(true);
  });
  it("merges into existing hooks and settings without touching them, and keeps a .bak", () => {
    const p = join(tmp(), "settings.json");
    const before = { model: "opus", permissions: { allow: ["Bash(ls)"] }, hooks: { UserPromptSubmit: [entry("my-script.sh")], PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "check.sh" }] }] } };
    writeFileSync(p, JSON.stringify(before));
    expect(installHook(p).changed).toBe(true);
    const after = read(p);
    expect(after.model).toBe("opus");
    expect(after.permissions).toEqual(before.permissions);
    expect(after.hooks.PreToolUse).toEqual(before.hooks.PreToolUse);
    expect(after.hooks.UserPromptSubmit[0]).toEqual(entry("my-script.sh"));
    expect(after.hooks.UserPromptSubmit).toHaveLength(2);
    expect(read(`${p}.bak`)).toEqual(before);
  });
  it("is idempotent", () => {
    const p = join(tmp(), "settings.json");
    installHook(p);
    const once = readFileSync(p, "utf8");
    expect(installHook(p)).toMatchObject({ ok: true, changed: false });
    expect(readFileSync(p, "utf8")).toBe(once);
    // an entry with another spelling (by hand, or an older version) is replaced by the current command, never doubled
    writeFileSync(p, JSON.stringify({ hooks: { UserPromptSubmit: [entry("aiusagemcp hook")] } }));
    expect(installHook(p, "claude", "aiusagewebmcp hook --agent claude").changed).toBe(true);
    expect(read(p).hooks.UserPromptSubmit).toEqual([{ hooks: [{ type: "command", command: "aiusagewebmcp hook --agent claude", timeout: 20 }] }]);
  });
  it("uninstall removes only its own entry", () => {
    const p = join(tmp(), "settings.json");
    const mixed = { hooks: [{ type: "command", command: "other.sh" }, { type: "command", command: HOOK_COMMAND }] };
    writeFileSync(p, JSON.stringify({ model: "opus", hooks: { UserPromptSubmit: [entry("my-script.sh"), mixed], Stop: [entry("done.sh")] } }));
    expect(uninstallHook(p)).toMatchObject({ ok: true, changed: true });
    expect(read(p)).toEqual({ model: "opus", hooks: { UserPromptSubmit: [entry("my-script.sh"), { hooks: [{ type: "command", command: "other.sh" }] }], Stop: [entry("done.sh")] } });
    expect(uninstallHook(p).changed).toBe(false);
    expect(isHookInstalled(p)).toBe(false);
  });
  it("uninstall leaves no empty hooks behind", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ model: "opus" }));
    installHook(p);
    uninstallHook(p);
    expect(read(p)).toEqual({ model: "opus" });
  });
  it("leaves a file it cannot parse alone", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, "{not json");
    for (const f of [installHook, uninstallHook]) expect(f(p)).toMatchObject({ ok: false, changed: false });
    expect(readFileSync(p, "utf8")).toBe("{not json");
    expect(existsSync(`${p}.bak`)).toBe(false);
    writeFileSync(p, JSON.stringify({ hooks: { UserPromptSubmit: "nope" } }));
    expect(installHook(p).ok).toBe(false);
  });
  it("finds the user and project settings", () => {
    expect(claudeSettingsPath({ env: {}, home: "/h" })).toBe(join("/h", ".claude", "settings.json"));
    expect(claudeSettingsPath({ env: { CLAUDE_CONFIG_DIR: "/c" }, home: "/h" })).toBe(join("/c", "settings.json"));
    expect(claudeSettingsPath({ project: true, cwd: "/p" })).toBe(join("/p", ".claude", "settings.json"));
  });
});

describe("check interval", () => {
  afterEach(() => vi.useRealTimers());
  it("is read again each time, so a change applies without a restart", async () => {
    vi.useFakeTimers();
    const runner = fakeRunner();
    const store = createStore({ runner });
    let minutes = 5;
    const stop = store.startBackground(() => minutes * 60_000);
    const refreshes = () => runner.calls.filter((c) => c[0] === "daily").length;
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect(refreshes()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(refreshes()).toBe(1);
    // shorter: the next check comes after the new interval, counted from the last one
    minutes = 1;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(refreshes()).toBe(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(refreshes()).toBe(3);
    // longer: it waits
    minutes = 30;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(refreshes()).toBe(3);
    stop();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(refreshes()).toBe(3);
  });
});

describe("the hook command", () => {
  const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
  it("uses the installed command when aiusagewebmcp is on PATH, but not npx's own cache folder", () => {
    const bin = join(tmp(), "bin");
    const npxBin = join(tmp(), "_npx", "abc", "node_modules", ".bin");
    for (const d of [bin, npxBin]) { mkdirSync(d, { recursive: true }); writeFileSync(join(d, "aiusagewebmcp"), ""); }
    expect(hasGlobalCommand({ PATH: bin }, process.platform)).toBe(true);
    expect(hasGlobalCommand({ PATH: npxBin }, process.platform)).toBe(false);
    expect(hasGlobalCommand({ PATH: "" }, process.platform)).toBe(false);
    expect(hookCommand("codex", true)).toBe("aiusagewebmcp hook --agent codex");
    expect(hookCommand("codex", false)).toBe("npx -y aiusagewebmcp hook --agent codex");
  });
  it("says npx is slow, and replaces the npx entry with the installed command later", () => {
    const p = join(tmp(), "claude", "settings.json");
    expect(installHook(p, "claude", "npx -y aiusagewebmcp hook --agent claude").message).toContain("npm install -g aiusagewebmcp");
    const r = installHook(p, "claude", "aiusagewebmcp hook --agent claude");
    expect(r).toMatchObject({ ok: true, changed: true });
    expect(r.message).not.toContain("npm install -g");
    expect(read(p).hooks.UserPromptSubmit).toEqual([{ hooks: [{ type: "command", command: "aiusagewebmcp hook --agent claude", timeout: 20 }] }]);
    expect(installHook(p, "claude", "aiusagewebmcp hook --agent claude")).toMatchObject({ ok: true, changed: false });
  });
});
