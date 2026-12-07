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
import { createConfigStore } from "./limits/config.js";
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

async function main(): Promise<number> {
  const o = parseArgs(process.argv.slice(2));
  if (o.error) {
    console.error(`${o.error}\n\n${HELP}`);
    return 2;
  }
  if (o.command === "help") { console.log(HELP); return 0; }
  if (o.command === "version") { console.log(version()); return 0; }

  if (o.command === "test-notification") {
    const r = await sendTestNotification();
    if (!r.ok) { console.error(`The notification could not be shown: ${r.error ?? "unknown error"}`); return 1; }
    console.log("Sent a test notification.");
    return 0;
  }

  // On stdio the MCP protocol owns stdout, so messages go to stderr there.
  const log = o.command === "mcp" ? (m: string) => console.error(m) : (m: string) => console.log(m);
  const config = createConfigStore();
  const monitor = createLimitMonitor({ config, notify: systemNotifier, log: (m) => console.error(m) });
  const store = createStore({
    runner: o.demo ? createDemoRunner() : createCcusageRunner(),
    ...(o.offline ? { offline: true } : {}),
    ...(o.since ? { since: o.since } : {}),
    // summary only prints; the MCP server and the dashboard watch the limits
    ...(o.command !== "summary" ? { onRefresh: (r) => { if (r.updatedAt !== null) void monitor.check(r.data).catch((e: unknown) => console.error(String(e))); } } : {}),
  });

  if (o.command === "mcp") {
    const server = createMcpServer({ store, config, monitor, notify: systemNotifier, version: version() });
    await server.connect(new StdioServerTransport());
    log(`aiusagemcp ${version()} MCP server running on stdio. Settings: ${config.path}`);
    void store.refresh();
    store.startBackground();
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
  store.startBackground();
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
