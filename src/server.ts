// The local server: static dashboard files, GET /api/usage, POST /api/refresh, GET/PUT /api/limits,
// POST /api/limits/test. Listens on 127.0.0.1 unless told otherwise, and always checks the Host header.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import type { UsageStore } from "./data/store.js";
import type { ConfigStore } from "./limits/config.js";
import { claudeSettingsPath, isHookInstalled } from "./hookInstall.js";
import { parseSettings } from "./limits/limits.js";
import type { LimitMonitor } from "./limits/monitor.js";
import { type Notifier, sendTestNotification } from "./limits/notify.js";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

/** DNS-rebinding guard: only loopback host names are served. */
export function isLocalHost(header: string | undefined): boolean {
  if (!header) return false;
  const m = /^(\[[0-9a-f:]+\]|[^:]+)(?::\d+)?$/i.exec(header.trim());
  const host = m?.[1]?.toLowerCase();
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]" || (host?.endsWith(".localhost") ?? false);
}

function isLocalOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  try {
    return isLocalHost(new URL(origin).host);
  } catch {
    return false;
  }
}

const SECURITY = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" };

function send(res: ServerResponse, status: number, body: string | Buffer, type: string): void {
  res.writeHead(status, { "Content-Type": type, ...SECURITY });
  res.end(body);
}
const sendJson = (res: ServerResponse, status: number, value: unknown): void => send(res, status, JSON.stringify(value), TYPES[".json"]!);

export interface AppOptions {
  store: UsageStore;
  /** Folder with the built dashboard (dist/ui). */
  uiDir: string;
  /** Limits (warnings); without them /api/limits answers 404. */
  config?: ConfigStore;
  monitor?: LimitMonitor;
  notify?: Notifier;
  /** Claude Code settings file to look for the hook in; default the user's. Tests point it at a temp dir. */
  claudeSettingsPath?: string;
}

const MAX_BODY = 64 * 1024;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error("Body too large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function limitsBody(opts: AppOptions) {
  const { settings } = opts.config!.read();
  const r = opts.store.get();
  return { settings, path: opts.config!.path, statuses: r.updatedAt !== null && opts.monitor ? opts.monitor.statuses(r.data) : [],
    hook: { installed: isHookInstalled(opts.claudeSettingsPath ?? claudeSettingsPath()), installCommand: `npx -y aiusagemcp hook install` } };
}

export function createApp(opts: AppOptions): Server {
  return createServer((req: IncomingMessage, res: ServerResponse) => {
    void handle(req, res, opts).catch((e: unknown) => {
      if (!res.headersSent) sendJson(res, 500, { error: e instanceof Error ? e.message : String(e) });
      else res.end();
    });
  });
}

async function handle(req: IncomingMessage, res: ServerResponse, opts: AppOptions): Promise<void> {
  if (!isLocalHost(req.headers.host)) return sendJson(res, 403, { error: "Forbidden host" });
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const method = req.method ?? "GET";

  if (url.pathname === "/api/usage") {
    if (method !== "GET") return sendJson(res, 405, { error: "Use GET" });
    return sendJson(res, 200, opts.store.get());
  }
  if (url.pathname === "/api/refresh") {
    if (method !== "POST") return sendJson(res, 405, { error: "Use POST" });
    if (!isLocalOrigin(req.headers.origin)) return sendJson(res, 403, { error: "Forbidden origin" });
    return sendJson(res, 200, await opts.store.refresh());
  }
  if (url.pathname === "/api/limits" && opts.config) {
    if (method === "GET") return sendJson(res, 200, limitsBody(opts));
    if (method !== "PUT") return sendJson(res, 405, { error: "Use GET or PUT" });
    if (!isLocalOrigin(req.headers.origin)) return sendJson(res, 403, { error: "Forbidden origin" });
    // a JSON content type cannot be sent cross-site without a preflight, which this server never answers
    if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) return sendJson(res, 415, { error: "Send JSON" });
    let body: unknown;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      return sendJson(res, 400, { error: "Bad JSON" });
    }
    const s = parseSettings(body);
    if (typeof s === "string") return sendJson(res, 400, { error: s });
    opts.config.saveSettings(s);
    const r = opts.store.get();
    // not awaited: a toast can take seconds to report back
    if (r.updatedAt !== null && opts.monitor) void opts.monitor.check(r.data, r.updatedAt).catch(() => {});
    return sendJson(res, 200, limitsBody(opts));
  }
  if (url.pathname === "/api/limits/test" && opts.config) {
    if (method !== "POST") return sendJson(res, 405, { error: "Use POST" });
    if (!isLocalOrigin(req.headers.origin)) return sendJson(res, 403, { error: "Forbidden origin" });
    const r = await sendTestNotification(opts.notify);
    return sendJson(res, r.ok ? 200 : 502, r);
  }
  if (url.pathname.startsWith("/api/")) return sendJson(res, 404, { error: "Not found" });
  if (method !== "GET" && method !== "HEAD") return sendJson(res, 405, { error: "Use GET" });

  let rel: string;
  try {
    rel = decodeURIComponent(url.pathname);
  } catch {
    return sendJson(res, 400, { error: "Bad path" });
  }
  if (rel === "/" || rel === "") rel = "/index.html";
  const file = normalize(join(opts.uiDir, rel));
  if (file !== opts.uiDir && !file.startsWith(opts.uiDir + sep)) return sendJson(res, 403, { error: "Forbidden" });
  try {
    const body = await readFile(file);
    return send(res, 200, method === "HEAD" ? "" : body, TYPES[extname(file)] ?? "application/octet-stream");
  } catch {
    // single-page app: unknown paths without an extension fall back to the dashboard
    if (!extname(rel)) {
      try {
        return send(res, 200, await readFile(join(opts.uiDir, "index.html")), TYPES[".html"]!);
      } catch { /* fall through */ }
    }
    return sendJson(res, 404, { error: "Not found" });
  }
}

/** Listens on host (127.0.0.1 by default), trying the next ports while one is busy. Resolves with the port used. */
export function listen(server: Server, port: number, tries = 20, host = "127.0.0.1"): Promise<number> {
  return new Promise((resolve, reject) => {
    const attempt = (p: number, left: number) => {
      const onError = (e: NodeJS.ErrnoException) => {
        server.off("listening", onListening);
        if (e.code === "EADDRINUSE" && left > 1 && p < 65535) attempt(p + 1, left - 1);
        else reject(e);
      };
      const onListening = () => {
        server.off("error", onError);
        resolve((server.address() as { port: number }).port);
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(p, host);
    };
    attempt(port, tries);
  });
}
