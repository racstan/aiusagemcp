import { mkdtempSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createStore } from "../src/data/store.js";
import { createApp, isLocalHost, listen } from "../src/server.js";
import { fakeRunner } from "./helpers.js";

const uiDir = mkdtempSync(join(tmpdir(), "aiud-"));
writeFileSync(join(uiDir, "index.html"), "<html>dash</html>");
writeFileSync(join(uiDir, "app.js"), "console.log(1)");

const server = createApp({ store: createStore({ runner: fakeRunner() }), uiDir });
let port = 0;
beforeAll(async () => {
  await listen(server, 0);
  port = (server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

function call(path: string, opts: { method?: string; host?: string; origin?: string } = {}): Promise<{ status: number; body: string; type: string }> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { host: opts.host ?? `127.0.0.1:${port}` };
    if (opts.origin) headers.origin = opts.origin;
    const req = request({ host: "127.0.0.1", port, path, method: opts.method ?? "GET", headers }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body, type: String(res.headers["content-type"] ?? "") }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("server", () => {
  it("serves the dashboard and static files", async () => {
    const a = await call("/");
    expect(a).toMatchObject({ status: 200, body: "<html>dash</html>" });
    expect(a.type).toContain("text/html");
    expect((await call("/app.js")).type).toContain("javascript");
    expect((await call("/some/page")).body).toBe("<html>dash</html>");
    expect((await call("/missing.png")).status).toBe(404);
  });
  it("refuses path traversal", async () => {
    expect((await call("/..%2f..%2fetc/passwd")).status).not.toBe(200);
  });
  it("answers /api/usage before and after a refresh", async () => {
    const before = JSON.parse((await call("/api/usage")).body);
    expect(before).toMatchObject({ loaded: false, errors: [], refreshing: false });
    const r = await call("/api/refresh", { method: "POST" });
    expect(r.status).toBe(200);
    const after = JSON.parse((await call("/api/usage")).body);
    expect(after.loaded).toBe(true);
    expect(after.updatedAt).toBeTruthy();
    expect(after.data.daily).toHaveLength(3);
    expect(after.data.sessions[0].project).toBe("Atlas");
  });
  it("checks methods", async () => {
    expect((await call("/api/usage", { method: "POST" })).status).toBe(405);
    expect((await call("/api/refresh")).status).toBe(405);
    expect((await call("/api/nope")).status).toBe(404);
  });
  it("rejects non-local Host headers (DNS rebinding)", async () => {
    expect((await call("/api/usage", { host: "evil.example.com" })).status).toBe(403);
    expect((await call("/", { host: "evil.example.com:4848" })).status).toBe(403);
    expect((await call("/api/usage", { host: `localhost:${port}` })).status).toBe(200);
  });
  it("rejects refreshes from other origins", async () => {
    expect((await call("/api/refresh", { method: "POST", origin: "https://evil.example.com" })).status).toBe(403);
  });
});

describe("isLocalHost", () => {
  it("accepts loopback names only", () => {
    for (const h of ["127.0.0.1", "127.0.0.1:4848", "localhost:1", "[::1]:80", "app.localhost"]) expect(isLocalHost(h)).toBe(true);
    for (const h of [undefined, "", "example.com", "127.0.0.1.evil.com", "localhost.evil.com:80", "10.0.0.1"]) expect(isLocalHost(h)).toBe(false);
  });
});
