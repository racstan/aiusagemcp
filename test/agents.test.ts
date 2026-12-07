import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AGENT_IDS, type AgentId } from "../src/agents.js";
import { parseArgs } from "../src/args.js";
import { normalizeUsage } from "../src/data/normalize.js";
import type { UsageData } from "../src/data/types.js";
import { type Refresh, hookJson, runHook } from "../src/hook.js";
import { agentHookPath, detectAgents, hookCommand, installHook, isHookInstalled, uninstallHook } from "../src/hookInstall.js";
import { createCacheStore, createConfigStore } from "../src/limits/config.js";
import { type Limit, limitStatuses } from "../src/limits/limits.js";
import { fixture } from "./helpers.js";

const { daily } = normalizeUsage(fixture("usage.json"));
const data: UsageData = { daily, sessions: [], blocks: [], hours: [] };
const NOW = new Date(2026, 11, 4, 12);
const lim: Limit = { id: "m", period: "month", metric: "cost", amount: 20, enabled: true };
const tmp = () => mkdtempSync(join(tmpdir(), "aium-agents-"));
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));

function setup() {
  const dir = tmp();
  const config = createConfigStore(dir);
  const cache = createCacheStore(dir);
  const settings = { notifications: true, checkIntervalMinutes: 5, agentHook: true, limits: [lim] };
  config.saveSettings(settings);
  cache.write({ updatedAt: new Date(NOW.getTime() - 60_000).toISOString(), statuses: limitStatuses(data, settings, "2026-12-04") });
  const refresh = vi.fn<Refresh>(async () => data);
  const run = (agent?: AgentId) => runHook({ config, cache, refresh, now: () => NOW, ...(agent ? { agent } : {}) });
  return { config, run };
}

const MSG = "aiusagemcp: you have used $29.80 this month, over your monthly limit of $20.00.";

describe("each agent's output format", () => {
  const context = expect.stringContaining("you have used $29.80 this month");
  it("claude and codex: systemMessage and UserPromptSubmit additionalContext", async () => {
    for (const a of ["claude", "codex"] as const)
      expect(JSON.parse((await setup().run(a))!)).toEqual({ systemMessage: MSG, hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: context } });
  });
  it("gemini: systemMessage and BeforeAgent additionalContext", async () => {
    expect(JSON.parse((await setup().run("gemini"))!)).toEqual({ systemMessage: MSG, hookSpecificOutput: { hookEventName: "BeforeAgent", additionalContext: context } });
  });
  it("vscode: systemMessage only", async () => {
    expect(JSON.parse((await setup().run("vscode"))!)).toEqual({ systemMessage: MSG });
  });
  it("defaults to claude", () => {
    const s = limitStatuses(data, { notifications: true, checkIntervalMinutes: 5, agentHook: true, limits: [lim] }, "2026-12-04");
    expect(hookJson(s)).toBe(hookJson(s, "claude"));
  });
});

describe("once per period per agent", () => {
  it("tells each agent once, independently", async () => {
    const { run, config } = setup();
    expect(await run("codex")).not.toBeNull();
    expect(await run("codex")).toBeNull();
    expect(await run("gemini")).not.toBeNull(); // another agent is not silenced
    expect(await run("claude")).not.toBeNull();
    expect(await run("claude")).toBeNull();
    expect(Object.keys(config.read().hookFired).sort()).toEqual(["claude", "codex", "gemini"]);
  });
  it("treats the old flat record as claude's", async () => {
    const { run, config } = setup();
    writeFileSync(config.path, JSON.stringify({ ...read(config.path), hookFired: { m: { period: "2026-12-01", amount: 20 } } }));
    expect(await run("claude")).toBeNull();
    expect(await run("codex")).not.toBeNull();
    expect(read(config.path).hookFired).toEqual({ claude: { m: { period: "2026-12-01", amount: 20 } }, codex: { m: { period: "2026-12-01", amount: 20 } } });
  });
});

describe.each(AGENT_IDS)("install for %s", (agent) => {
  const file = () => join(tmp(), "cfg", "f.json");
  const cmd = hookCommand(agent, false);
  const event = agent === "gemini" ? "BeforeAgent" : "UserPromptSubmit";
  const ours = (p: string): unknown[] => {
    const list = read(p).hooks[event] as unknown[];
    return agent === "vscode" ? list : list.flatMap((g) => (g as { hooks: unknown[] }).hooks);
  };
  it("writes the documented shape and the --agent command", () => {
    const p = file();
    expect(installHook(p, agent, cmd)).toMatchObject({ ok: true, changed: true });
    expect(cmd).toBe(`npx -y aiusagewebmcp hook --agent ${agent}`);
    expect(ours(p)).toEqual([expect.objectContaining({ type: "command", command: cmd })]);
    if (agent === "gemini") expect(read(p).hooks.BeforeAgent[0]).toMatchObject({ matcher: "*", hooks: [{ name: "aiusagemcp", timeout: 20000 }] });
    if (agent === "vscode") expect(read(p).version).toBe(1);
    expect(isHookInstalled(p, agent)).toBe(true);
  });
  it("is idempotent, keeps other entries and a .bak, and uninstalls only itself", () => {
    const p = file();
    mkdirSync(join(p, ".."), { recursive: true });
    const other = agent === "vscode" ? { type: "command", command: "x.sh" } : { hooks: [{ type: "command", command: "x.sh" }] };
    const before = { keep: { a: 1 }, hooks: { [event]: [other], Stop: [{ hooks: [{ type: "command", command: "done.sh" }] }] } };
    writeFileSync(p, JSON.stringify(before));
    expect(installHook(p, agent).changed).toBe(true);
    const once = readFileSync(p, "utf8");
    expect(read(`${p}.bak`)).toEqual(before);
    expect(installHook(p, agent)).toMatchObject({ ok: true, changed: false });
    expect(readFileSync(p, "utf8")).toBe(once);
    expect(read(p).keep).toEqual({ a: 1 });
    expect(read(p).hooks[event][0]).toEqual(other);
    expect(uninstallHook(p, agent).changed).toBe(true);
    expect(read(p)).toEqual(before);
    expect(uninstallHook(p, agent).changed).toBe(false);
  });
  it("refuses a file that is not valid JSON", () => {
    const p = file();
    mkdirSync(join(p, ".."), { recursive: true });
    writeFileSync(p, "{nope");
    for (const f of [installHook, uninstallHook]) expect(f(p, agent)).toMatchObject({ ok: false, changed: false });
    expect(readFileSync(p, "utf8")).toBe("{nope");
    expect(existsSync(`${p}.bak`)).toBe(false);
  });
});

describe("paths and --all", () => {
  it("respects each agent's home-dir variable and the default folders", () => {
    expect(agentHookPath("codex", { env: { CODEX_HOME: "/c" }, home: "/h" })).toBe(join("/c", "hooks.json"));
    expect(agentHookPath("codex", { env: {}, home: "/h" })).toBe(join("/h", ".codex", "hooks.json"));
    expect(agentHookPath("vscode", { env: { COPILOT_HOME: "/p" }, home: "/h" })).toBe(join("/p", "hooks", "aiusagemcp.json"));
    expect(agentHookPath("vscode", { env: {}, home: "/h" })).toBe(join("/h", ".copilot", "hooks", "aiusagemcp.json"));
    expect(agentHookPath("gemini", { env: {}, home: "/h" })).toBe(join("/h", ".gemini", "settings.json"));
    expect(agentHookPath("claude", { env: { CLAUDE_CONFIG_DIR: "/k" }, home: "/h" })).toBe(join("/k", "settings.json"));
  });
  it("detects the agents whose folder exists", () => {
    const home = tmp();
    expect(detectAgents({ env: {}, home })).toEqual([]);
    mkdirSync(join(home, ".codex"));
    mkdirSync(join(home, ".gemini"));
    expect(detectAgents({ env: {}, home })).toEqual(["codex", "gemini"]);
    const env = { COPILOT_HOME: join(home, "cp") };
    expect(detectAgents({ env, home })).toEqual(["codex", "gemini"]);
    mkdirSync(join(home, "cp"));
    expect(detectAgents({ env, home })).toEqual(["codex", "gemini", "vscode"]);
  });
  it("parses --agent and --all", () => {
    expect(parseArgs(["hook"])).toMatchObject({ agent: "claude", all: false });
    expect(parseArgs(["hook", "--agent", "codex"])).toMatchObject({ agent: "codex", error: undefined });
    expect(parseArgs(["hook", "install", "--agent=gemini"])).toMatchObject({ hookAction: "install", agent: "gemini" });
    expect(parseArgs(["hook", "install", "--all"])).toMatchObject({ all: true });
    expect(parseArgs(["hook", "--agent", "cursor"]).error).toMatch(/--agent needs one of claude, codex, gemini, vscode/);
  });
});
