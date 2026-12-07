import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createStore } from "../src/data/store.js";
import { createConfigStore } from "../src/limits/config.js";
import { createLimitMonitor } from "../src/limits/monitor.js";
import { createMcpServer, periodRange } from "../src/mcp.js";
import { fakeRunner } from "./helpers.js";

const now = () => new Date(2026, 11, 4, 12);
const config = createConfigStore(mkdtempSync(join(tmpdir(), "aium-mcp-")));
const notify = vi.fn(async () => ({ ok: true }));
const monitor = createLimitMonitor({ config, notify, now });
const store = createStore({ runner: fakeRunner(), now, onRefresh: (r) => void monitor.check(r.data) });
const server = createMcpServer({ store, config, monitor, notify, version: "0.0.0-test", now, agentHookPaths: { claude: join(tmpdir(), "aium-none", "a.json"), codex: join(tmpdir(), "aium-none", "b.json"), gemini: join(tmpdir(), "aium-none", "c.json"), vscode: join(tmpdir(), "aium-none", "d.json") } });
const client = new Client({ name: "test", version: "1" });

beforeAll(async () => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
});
afterAll(async () => { await client.close(); await server.close(); });

async function tool(name: string, args: Record<string, unknown> = {}): Promise<{ isError: boolean; text: string; json: any }> {
  const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { type: string; text: string }[] };
  const text = r.content[0]?.text ?? "";
  let json: unknown;
  try { json = JSON.parse(text); } catch { json = undefined; }
  return { isError: Boolean(r.isError), text, json };
}

describe("MCP server", () => {
  it("lists its tools", async () => {
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual(["get_usage", "get_usage_summary", "list_limits", "remove_limit", "send_test_notification", "set_limit", "set_notifications"]);
  });
  it("gives a usage summary", async () => {
    const r = await tool("get_usage_summary");
    expect(r.isError).toBe(false);
    expect(r.json.periods.map((p: { period: string; costUsd: number }) => [p.period, p.costUsd])).toEqual([
      ["Today", 4.2], ["This week", 29.8], ["This month", 29.8], ["Last 30 days", 29.8], ["All time", 29.8],
    ]);
  });
  it("gives usage for a period or a custom range", async () => {
    const today = await tool("get_usage");
    expect(today.json.range).toEqual({ from: "2026-12-04", to: "2026-12-04" });
    expect(today.json.costUsd).toBeCloseTo(4.2);
    const week = await tool("get_usage", { period: "this_week" });
    expect(week.json.costUsd).toBeCloseTo(29.8);
    expect(week.json.byDay.length).toBeGreaterThan(1);
    expect(week.json.byAgent[0]).toHaveProperty("agent");
    const custom = await tool("get_usage", { from: "2026-12-04", to: "2026-12-04" });
    expect(custom.json.costUsd).toBeCloseTo(4.2);
    expect((await tool("get_usage", { from: "yesterday" })).isError).toBe(true);
  });
  it("adds, changes, lists and removes limits, and notifies once", async () => {
    const added = await tool("set_limit", { period: "month", metric: "cost", amount: 20 });
    expect(added.json.saved).toMatchObject({ id: "month-cost", amount: 20, enabled: true });
    expect(notify).toHaveBeenCalledTimes(1);
    await tool("set_limit", { period: "month", metric: "cost", amount: 20, id: "month-cost" });
    expect(notify).toHaveBeenCalledTimes(1);
    const list = await tool("list_limits");
    expect(list.json.notifications).toBe(true);
    expect(list.json.limits[0]).toMatchObject({ id: "month-cost", over: true, percentUsed: 149 });
    expect((await tool("set_limit", { id: "nope", period: "day", metric: "cost", amount: 1 })).isError).toBe(true);
    expect((await tool("set_notifications", { enabled: false })).json).toEqual({ notifications: false, agentHook: true, checkIntervalMinutes: 5 });
    expect(config.read().settings.notifications).toBe(false);
    expect((await tool("remove_limit", { id: "month-cost" })).json.limits).toEqual([]);
    expect((await tool("remove_limit", { id: "month-cost" })).isError).toBe(true);
  });
  it("lists which agents have the hook", async () => {
    expect((await tool("list_limits")).json).toMatchObject({ hookAgents: [{ id: "claude", installed: false }, { id: "codex", installed: false }, { id: "gemini", installed: false }, { id: "vscode", installed: false }] });
  });
  it("sets the check interval and the agent hook, and shows them in list_limits", async () => {
    expect((await tool("list_limits")).json).toMatchObject({ checkIntervalMinutes: 5, agentHook: true });
    expect((await tool("set_notifications", { checkIntervalMinutes: 15, agentHook: false })).json).toEqual({ notifications: false, agentHook: false, checkIntervalMinutes: 15 });
    expect(config.read().settings).toMatchObject({ checkIntervalMinutes: 15, agentHook: false });
    expect((await tool("list_limits")).json).toMatchObject({ checkIntervalMinutes: 15, agentHook: false });
    expect((await tool("set_notifications", { checkIntervalMinutes: 0 })).isError).toBe(true);
    expect((await tool("set_notifications", { checkIntervalMinutes: 1441 })).isError).toBe(true);
    expect((await tool("set_notifications", {})).isError).toBe(true);
    expect(config.read().settings.checkIntervalMinutes).toBe(15);
  });
  it("sends a test notification", async () => {
    notify.mockClear();
    expect((await tool("send_test_notification")).json).toEqual({ sent: true });
    expect(notify).toHaveBeenCalledWith("Test notification", expect.any(String));
  });
  it("maps periods to dates", () => {
    expect(periodRange("this_month", "2026-12-04")).toEqual({ from: "2026-12-01", to: "2026-12-04" });
    expect(periodRange("last_7_days", "2026-12-04")).toEqual({ from: "2026-11-28", to: "2026-12-04" });
    expect(periodRange("all", "2026-12-04")).toEqual({ from: null, to: null });
  });
});
