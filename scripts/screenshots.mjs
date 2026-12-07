// Makes the README media in docs/media from made-up data (`--demo`): screenshots of the dashboard in light and
// dark, a phone view, a terminal picture of the summary, and a GIF tour. It starts the built CLI, drives a
// headless Edge or Chrome through the DevTools protocol (no extra packages) and needs ffmpeg on PATH for the GIF.
// A development tool only; not shipped.
//
//   npm run build && npm run media
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { openBrowser, recorder, sleep } from "./lib/cdp.mjs";

const out = resolve(process.argv[2] ?? "docs/media");
mkdirSync(out, { recursive: true });
const W = 1440;
const H = 900;

const freePort = () => new Promise((res, rej) => {
  const s = createServer();
  s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => res(port)); });
  s.on("error", rej);
});

// Sample warnings in a throwaway settings folder: the daily one is over its limit (a red bar) and already marked
// as notified today, so no real notification pops up while the pictures are taken.
const configDir = mkdtempSync(join(tmpdir(), "aiusagemcp-media-"));
const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
writeFileSync(join(configDir, "settings.json"), JSON.stringify({
  notifications: true,
  limits: [
    { id: "day-cost", period: "day", metric: "cost", amount: 50, enabled: true },
    { id: "month-cost", period: "month", metric: "cost", amount: 1000, enabled: true },
    { id: "week-tokens", period: "week", metric: "tokens", amount: 500e6, enabled: true },
  ],
  fired: { "day-cost": { period: today, amount: 50 } },
}));

const port = await freePort();
const server = spawn(process.execPath, ["dist/cli.js", "dashboard", "--demo", "--no-open", "--port", String(port)], {
  stdio: "ignore",
  env: { ...process.env, AIUSAGEMCP_CONFIG_DIR: configDir },
});
const base = `http://127.0.0.1:${port}/`;
for (let i = 0; i < 50; i++) {
  try { if ((await fetch(base)).ok) break; } catch { /* not up yet */ }
  await sleep(200);
}

const page = await openBrowser({ width: W, height: H });
const size = (f) => `${(statSync(f).size / 1024).toFixed(0)} KB`;

/** Opens a page of the dashboard with the given theme and motion preference, and waits until the data is shown. */
async function open(hash, { theme = "light", motion = "off" } = {}) {
  await page.navigate("about:blank");
  await page.navigate(base);
  await sleep(400);
  await page.evaluate(`localStorage.setItem("aiusagemcp.theme", ${JSON.stringify(theme)}); localStorage.setItem("aiusagemcp.motion", ${JSON.stringify(motion)}); localStorage.setItem("aiusagemcp.claude-window", "on"); location.hash = ${JSON.stringify(hash)}; location.reload()`);
  await sleep(600);
  await maskPath();
  await ready();
}
async function ready() {
  for (let i = 0; i < 60; i++) {
    const ok = await page.evaluate(`!!document.querySelector(".page-title") && !document.querySelector("[aria-busy=true]") && !/Loading/.test(document.querySelector(".status .when")?.textContent ?? "")`);
    if (ok) break;
    await sleep(250);
  }
  await sleep(700);
}
const click = (selector, text) => page.evaluate(`(() => {
  const els = [...document.querySelectorAll(${JSON.stringify(selector)})];
  const el = els.find((e) => ${JSON.stringify(text ?? "")} === "" || e.textContent.trim() === ${JSON.stringify(text ?? "")});
  if (!el) throw new Error("not found: " + ${JSON.stringify(selector + " " + (text ?? ""))});
  el.click();
})()`);
// The Warnings panel shows where the settings file is; the throwaway folder's path holds this computer's user
// name, so the pictures show the usual Windows path instead (kept up while the page changes, for the GIF too).
const maskPath = () => page.evaluate(`setInterval(() => {
  const path = ["C:", "Users", "you", "AppData", "Roaming", "aiusagemcp", "settings.json"].join(String.fromCharCode(92));
  for (const p of document.querySelectorAll(".limits p")) if (p.textContent.startsWith("Saved in ") && !p.dataset.masked) {
    p.textContent = "Saved in " + path; p.dataset.masked = "1";
  }
}, 30)`);

const still = async (name) => {
  await sleep(500);
  const f = resolve(out, name);
  writeFileSync(f, await page.screenshot());
  console.log(`  ${name} ${size(f)}`);
};

try {
  console.log("Stills:");
  await page.size(W, H, false, 2);
  await open("#/overview", { theme: "light" });
  await still("overview-light.png");
  await open("#/overview", { theme: "dark" });
  await still("overview-dark.png");
  await open("#/detailed", { theme: "light" });
  await still("detailed.png");
  await open("#/sessions", { theme: "light" });
  await click("th.sortable", "Cost");
  await still("sessions.png");
  await open("#/models", { theme: "light" });
  await still("models.png");
  await open("#/settings", { theme: "light" });
  await still("settings.png");
  await page.evaluate(`document.querySelector(".limits").scrollIntoView({ block: "center" })`);
  await sleep(300);
  await still("warnings.png");
  await page.size(390, 844, true, 2);
  await open("#/overview", { theme: "light" });
  await still("phone.png");

  console.log("Summary picture:");
  const r = spawnSync(process.execPath, ["dist/cli.js", "summary", "--demo"], { env: { ...process.env, FORCE_COLOR: "1" }, encoding: "utf8" });
  const COLORS = { "38;5;135": "#b388ff", "38;5;168": "#ff7eb6", "38;5;208": "#ffa94d", "38;5;37": "#2dd4bf" };
  // eslint-disable-next-line no-control-regex
  const html = r.stdout.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\x1b\[([0-9;]*)m/g, (_, c) =>
    c === "0" ? "</span>" : `<span style="${c === "1" ? "font-weight:700;color:#fff" : c === "2" ? "color:#7d8590" : `color:${COLORS[c] ?? "#d7dae0"}`}">`);
  const lines = r.stdout.split("\n").length;
  const doc = `<!doctype html><meta charset="utf-8"><style>
    html,body{margin:0;background:#e9e4f7;height:100%}
    body{display:flex;align-items:center;justify-content:center}
    .term{width:760px;background:#14131a;border-radius:12px;overflow:hidden;box-shadow:0 16px 40px rgba(60,30,120,.28)}
    .bar{height:36px;background:#221f2e;display:flex;align-items:center;gap:8px;padding:0 14px;color:#9a97a8;font:13px "Segoe UI",sans-serif}
    .dot{width:12px;height:12px;border-radius:50%;background:#ff5f57}.dot:nth-child(2){background:#febc2e}.dot:nth-child(3){background:#28c840}
    pre{margin:0;padding:16px 22px 20px;font:15px/1.5 "Cascadia Mono",Consolas,monospace;color:#d7dae0}
  </style><div class="term"><div class="bar"><span class="dot"></span><span class="dot"></span><span class="dot"></span><span style="margin-left:8px">aiusagemcp summary</span></div><pre><span style="color:#7ee0a6">$</span> <b style="color:#fff">npx aiusagewebmcp summary --demo</b>\n${html}</pre></div>`;
  await page.size(900, Math.max(520, lines * 23 + 160), false, 2);
  await page.navigate("about:blank");
  await sleep(200);
  const { frameTree } = await page.send("Page.getFrameTree");
  await page.send("Page.setDocumentContent", { frameId: frameTree.frame.id, html: doc });
  await still("summary.png");

  console.log("Tour GIF:");
  await page.size(1280, 800, false, 1);
  await open("#/overview", { theme: "light", motion: "on" });
  const rec = recorder(page, "tour");
  await rec.hold(2.2);
  await click(".seg.sm button", "Week");
  await rec.burst(900);
  await rec.hold(1.2);
  await click(".seg.sm button", "Month");
  await rec.burst(900);
  await rec.hold(1.2);
  await click(".seg.sm button", "Day");
  await rec.burst(700);
  await click("a[data-page=detailed]");
  await rec.burst(1200);
  await rec.hold(1.8);
  await click(".seg button", "5 hours");
  await rec.burst(900);
  await rec.hold(1.8);
  await click("a[data-page=sessions]");
  await rec.burst(1000);
  await rec.hold(0.8);
  await click("th.sortable", "Cost");
  await rec.burst(700);
  await rec.hold(1.8);
  await click("a[data-page=settings]");
  await rec.burst(1000);
  for (let i = 0; i < 40 && !(await page.evaluate(`!!document.querySelector(".limits")`)); i++) await rec.burst(100);
  await page.evaluate(`document.querySelector(".limits").scrollIntoView({ block: "center", behavior: "smooth" })`);
  await rec.burst(1000);
  await rec.hold(2.4);
  await click("a[data-page=overview]");
  await rec.burst(1000);
  await click(".seg button", "Dark");
  await rec.burst(900);
  await rec.hold(2.2);
  rec.encode(out, { width: 960, colors: 128, fps: 10 });
} finally {
  await page.close();
  server.kill();
  rmSync(configDir, { recursive: true, force: true });
}
