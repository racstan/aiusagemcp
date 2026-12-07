#!/usr/bin/env node
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { HELP, parseArgs } from "./args.js";
import { createDemoRunner } from "./data/demo.js";
import { createCcusageRunner } from "./data/runner.js";
import { createStore } from "./data/store.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ccusageRefresh, runHook } from "./hook.js";
import { AGENT_IDS, type AgentId } from "./agents.js";
import { agentHookPath, claudeSettingsPath, detectAgents, installHook, uninstallHook } from "./hookInstall.js";
import { createCacheStore, createConfigStore } from "./limits/config.js";
import { createLimitMonitor } from "./limits/monitor.js";
import { sendTestNotification, systemNotifier } from "./limits/notify.js";
import { createMcpServer } from "./mcp.js";
import { createApp, listen } from "./server.js";
import { buildSummary, renderSummary, useColor } from "./summary.js";

const here = dirname(fileURLToPath(import.meta.url));

function version(): string {
  try {
    return (JSON.parse(readFileSync(join(here, "..", "package.json"), "utf8")) as { version: string }).version;
  } catch {
    return "unknown";
  }
}

export function openBrowser(url: string): void {
  const [cmd, args] =
    process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try {
    const child = spawn(cmd, args, { stdio: "ignore", detached: true, windowsHide: true });
    child.on("error", () => {});
    child.unref();
  } catch { /* the URL is printed anyway */ }
}

function changeHook(action: "install" | "uninstall", agent: AgentId, all: boolean, project: boolean): number {
  const change = action === "install" ? installHook : uninstallHook;
  const targets = all ? detectAgents() : [agent];
  if (targets.length === 0) { console.log(`No supported agent folder was found (looked for ${AGENT_IDS.join(", ")}). Nothing was changed.`); return 0; }
  let code = 0;
  for (const a of targets) {
    const r = change(a === "claude" && project && !all ? claudeSettingsPath({ project }) : agentHookPath(a), a);
    (r.ok ? console.log : console.error)(r.message);
    if (!r.ok) code = 1;
  }
  return code;
}

/** Waits for the agent to finish sending the prompt JSON (not used), but never for long. */
const drainStdin = (): Promise<void> =>
  new Promise((resolve) => {
    const t = setTimeout(resolve, 300);
    process.stdin.on("error", () => resolve());
    process.stdin.on("end", () => { clearTimeout(t); resolve(); });
    process.stdin.resume();
  });

/** Runs as an agent's prompt hook: prints JSON when a limit is newly over, and always exits 0. */
async function runHookCommand(agent: AgentId): Promise<number> {
  try {
    await drainStdin();
    const out = await runHook({ config: createConfigStore(), cache: createCacheStore(), refresh: ccusageRefresh(), agent });
    if (out) await new Promise<void>((resolve) => process.stdout.write(`${out}\n`, () => resolve()));
  } catch { /* never break the prompt */ }
  process.exit(0);
}

async function main(): Promise<number> {
  const o = parseArgs(process.argv.slice(2));
  if (o.error) {
    console.error(`${o.error}\n\n${HELP}`);
    return o.command === "hook" ? 1 : 2; // exit 2 from an agent hook would block the prompt
  }
  if (o.command === "help") { console.log(HELP); return 0; }
  if (o.command === "version") { console.log(version()); return 0; }

  if (o.command === "test-notification") {
    const r = await sendTestNotification();
    if (!r.ok) { console.error(`The notification could not be shown: ${r.error ?? "unknown error"}`); return 1; }
    console.log("Sent a test notification.");
    return 0;
  }

  if (o.command === "hook") return o.hookAction === "run" ? runHookCommand(o.agent) : changeHook(o.hookAction, o.agent, o.all, o.project);

  // read each time, so a change in the settings applies without a restart
  const checkEveryMs = () => config.read().settings.checkIntervalMinutes * 60_000;
  // On stdio the MCP protocol owns stdout, so messages go to stderr there.
  const log = o.command === "mcp" ? (m: string) => console.error(m) : (m: string) => console.log(m);
  const config = createConfigStore();
  const monitor = createLimitMonitor({ config, ...(o.demo ? {} : { cache: createCacheStore() }), notify: systemNotifier, log: (m) => console.error(m) });
  const store = createStore({
    runner: o.demo ? createDemoRunner() : createCcusageRunner(),
    ...(o.offline ? { offline: true } : {}),
    ...(o.since ? { since: o.since } : {}),
    // summary only prints; the MCP server and the dashboard watch the limits
    ...(o.command !== "summary" ? { onRefresh: (r) => { if (r.updatedAt !== null) void monitor.check(r.data, r.updatedAt).catch((e: unknown) => console.error(String(e))); } } : {}),
  });

  if (o.command === "mcp") {
    const server = createMcpServer({ store, config, monitor, notify: systemNotifier, version: version() });
    await server.connect(new StdioServerTransport());
    log(`aiusagemcp ${version()} MCP server running on stdio. Settings: ${config.path}`);
    void store.refresh();
    store.startBackground(checkEveryMs);
    const close = () => { void server.close().finally(() => process.exit(0)); };
    process.on("SIGINT", close);
    process.on("SIGTERM", close);
    return -1;
  }

  if (o.command === "summary") {
    const r = await store.refresh();
    if (r.errors.length > 0) for (const e of r.errors) console.error(`Warning: ${e.message}`);
    if (r.updatedAt === null) return 1;
    if (o.json) console.log(JSON.stringify(r.data, null, 2));
    else console.log(renderSummary(buildSummary(r.data), useColor()));
    return 0;
  }

  const server = createApp({ store, uiDir: join(here, "ui"), config, monitor, notify: systemNotifier });
  const port = await listen(server, o.port ?? 4848, 20, o.host);
  const url = `http://127.0.0.1:${port}`;
  console.log(`aiusagemcp is running at ${url}  (Ctrl+C to stop)`);
  console.log(o.demo ? "Showing made-up sample data (--demo); ccusage is not run." : "Reading your usage logs with ccusage; the first load takes a few seconds.");
  void store.refresh();
  store.startBackground(checkEveryMs);
  if (o.open) openBrowser(url);
  const stop = () => {
    server.close(() => process.exit(0));
    server.closeAllConnections();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  return -1; // keep running
}

main().then(
  (code) => { if (code >= 0) process.exitCode = code; },
  (e: unknown) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; },
);
