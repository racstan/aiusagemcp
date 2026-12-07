import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createStore } from "../src/data/store.js";
import { createConfigStore } from "../src/limits/config.js";
import { createLimitMonitor } from "../src/limits/monitor.js";
import { installHook } from "../src/hookInstall.js";
import { createApp, listen } from "../src/server.js";
import { fakeRunner } from "./helpers.js";

const now = () => new Date(2026, 11, 4, 12);
const config = createConfigStore(mkdtempSync(join(tmpdir(), "aium-srv-")));
const notify = vi.fn(async () => ({ ok: true }));
const monitor = createLimitMonitor({ config, notify, now });
const store = createStore({ runner: fakeRunner(), now });
const claudeDir = mkdtempSync(join(tmpdir(), "aium-claude-"));
const claudeSettings = join(claudeDir, "settings.json");
const server = createApp({ store, uiDir: mkdtempSync(join(tmpdir(), "aium-ui-")), config, monitor, notify, agentHookPaths: { claude: claudeSettings, codex: join(claudeDir, "codex-hooks.json"), gemini: join(claudeDir, "gemini-settings.json"), vscode: join(claudeDir, "vscode-hook.json") } });
let base = "";
beforeAll(async () => {
  await listen(server, 0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await store.refresh();
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const put = (body: unknown, headers: Record<string, string> = { "Content-Type": "application/json" }) =>
  fetch(`${base}/api/limits`, { method: "PUT", headers, body: typeof body === "string" ? body : JSON.stringify(body) });

describe("/api/limits", () => {
  it("reads the empty settings", async () => {
    const r = await fetch(`${base}/api/limits`);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ settings: { notifications: true, checkIntervalMinutes: 5, agentHook: true, limits: [] }, statuses: [], path: config.path });
  });
  it("saves limits, returns their status and notifies once", async () => {
    const limits = [{ id: "m", period: "month", metric: "cost", amount: 20, enabled: true }];
    const r = await put({ notifications: true, limits });
    expect(r.status).toBe(200);
    const j = (await r.json()) as { settings: unknown; statuses: { over: boolean; used: number }[] };
    expect(j.settings).toEqual({ notifications: true, checkIntervalMinutes: 5, agentHook: true, limits });
    expect(j.statuses[0]).toMatchObject({ over: true });
    expect(notify).toHaveBeenCalledTimes(1);
    await put({ notifications: true, limits });
    expect(notify).toHaveBeenCalledTimes(1);
  });
  it("saves the check interval and the hook switch", async () => {
    const r = await put({ notifications: true, checkIntervalMinutes: 30, agentHook: false, limits: [] });
    expect(((await r.json()) as { settings: unknown }).settings).toEqual({ notifications: true, checkIntervalMinutes: 30, agentHook: false, limits: [] });
    expect(config.read().settings).toMatchObject({ checkIntervalMinutes: 30, agentHook: false });
    expect((await put({ checkIntervalMinutes: 0, limits: [] })).status).toBe(400);
    expect((await put({ checkIntervalMinutes: 1.5, limits: [] })).status).toBe(400);
  });
  it("lists the agents and whether each has the hook", async () => {
    const get = async () => ((await (await fetch(`${base}/api/limits`)).json()) as { agents: { id: string; name: string; installed: boolean; installCommand: string }[] }).agents;
    expect(await get()).toEqual([
      { id: "claude", name: "Claude Code", installed: false, installCommand: "npx -y aiusagewebmcp hook install --agent claude" },
      { id: "codex", name: "Codex CLI", installed: false, installCommand: "npx -y aiusagewebmcp hook install --agent codex" },
      { id: "gemini", name: "Gemini CLI", installed: false, installCommand: "npx -y aiusagewebmcp hook install --agent gemini" },
      { id: "vscode", name: "VS Code (Copilot agent)", installed: false, installCommand: "npx -y aiusagewebmcp hook install --agent vscode" },
    ]);
    installHook(claudeSettings);
    installHook(join(claudeDir, "codex-hooks.json"), "codex");
    expect((await get()).map((a) => a.installed)).toEqual([true, true, false, false]);
  });
  it("still reads the old claudeCodeHook key", async () => {
    const r = await put({ claudeCodeHook: false, limits: [] });
    expect(((await r.json()) as { settings: { agentHook: boolean } }).settings.agentHook).toBe(false);
    await put({ agentHook: true, limits: [] });
  });
  it("refuses bad input, other sites and non-JSON bodies", async () => {
    expect((await put({ limits: [{ id: "m", period: "year", metric: "cost", amount: 1 }] })).status).toBe(400);
    expect((await put("{nope")).status).toBe(400);
    expect((await put({ limits: [] }, { "Content-Type": "text/plain" })).status).toBe(415);
    expect((await put({ limits: [] }, { "Content-Type": "application/json", Origin: "https://evil.example" })).status).toBe(403);
    expect((await fetch(`${base}/api/limits`, { method: "DELETE" })).status).toBe(405);
  });
  it("sends a test notification", async () => {
    notify.mockClear();
    const r = await fetch(`${base}/api/limits/test`, { method: "POST" });
    expect(await r.json()).toEqual({ ok: true });
    expect(notify).toHaveBeenCalledOnce();
  });
});
