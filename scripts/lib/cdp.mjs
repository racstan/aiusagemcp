// Helpers for the media script: a headless Edge or Chrome driven through the DevTools protocol (no extra
// packages) and a frame recorder that encodes a GIF with ffmpeg. Development only; not shipped.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CANDIDATES = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];

/** Starts the browser and connects to its first page. */
export async function openBrowser({ width = 1440, height = 900, browserPath } = {}) {
  const browser = [browserPath, process.env.MEDIA_BROWSER, ...CANDIDATES].filter(Boolean).find((p) => existsSync(p));
  if (!browser) throw new Error("No Edge or Chrome found; set MEDIA_BROWSER to its path.");
  const profile = mkdtempSync(join(tmpdir(), "aiusagemcp-media-"));
  const port = 9300 + Math.floor(Math.random() * 500);
  const proc = spawn(browser, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${width},${height}`, "--hide-scrollbars", "--no-first-run", "--force-color-profile=srgb",
    "--disable-gpu", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "about:blank"], { stdio: "ignore" });

  let wsUrl;
  for (let i = 0; i < 50 && !wsUrl; i++) {
    await sleep(200);
    try {
      const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      wsUrl = pages.find((p) => p.type === "page")?.webSocketDebuggerUrl;
    } catch {
      // not up yet
    }
  }
  if (!wsUrl) throw new Error("The browser did not start.");
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let nextId = 1;
  const waiting = new Map();
  ws.addEventListener("message", (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && waiting.has(msg.id)) {
      waiting.get(msg.id)(msg);
      waiting.delete(msg.id);
    }
  });
  const send = (method, params = {}, timeoutMs = 20000) =>
    new Promise((done, fail) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        waiting.delete(id);
        fail(new Error(`${method}: no answer from the browser in ${timeoutMs / 1000} s`));
      }, timeoutMs);
      waiting.set(id, (m) => {
        clearTimeout(timer);
        if (m.error) fail(new Error(`${method}: ${m.error.message}`));
        else done(m.result);
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`evaluate: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result?.value;
  };
  await send("Page.enable");
  const page = {
    send,
    evaluate,
    profile,
    async size(w, h, mobile = false, scale = 1) {
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: scale, mobile });
      await send("Emulation.setTouchEmulationEnabled", { enabled: mobile });
    },
    async screenshot() {
      for (let attempt = 1; ; attempt++) {
        try {
          const { data } = await send("Page.captureScreenshot", { format: "png" }, 8000);
          return Buffer.from(data, "base64");
        } catch (e) {
          if (attempt >= 4) throw e;
        }
      }
    },
    async navigate(url) {
      await send("Page.navigate", { url });
    },
    async close() {
      ws.close();
      proc.kill();
      await sleep(500);
      try {
        rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch {
        // the browser may still hold a file; the temp folder is cleaned up by the system
      }
    },
  };
  await page.size(width, height);
  return page;
}

/** Collects screenshots, each shown for a number of seconds, and turns them into a GIF. */
export function recorder(page, name) {
  const frames = [];
  const dir = mkdtempSync(join(page.profile, `${name}-`));
  const save = (png, seconds) => {
    const file = join(dir, `f${String(frames.length).padStart(4, "0")}.png`);
    writeFileSync(file, png);
    frames.push({ file, seconds });
  };
  return {
    /** One frame, held for the given time. */
    async hold(seconds) {
      save(await page.screenshot(), seconds);
    },
    /** Frames as fast as the browser gives them for `ms`, each held for as long as it really lasted (motion). */
    async burst(ms) {
      const until = Date.now() + ms;
      let last = Date.now();
      let png = await page.screenshot();
      while (Date.now() < until) {
        const next = await page.screenshot();
        const now = Date.now();
        save(png, Math.min(0.2, (now - last) / 1000));
        last = now;
        png = next;
      }
      save(png, Math.min(0.2, Math.max(0.05, (Date.now() - last) / 1000)));
    },
    get seconds() {
      return frames.reduce((s, f) => s + f.seconds, 0);
    },
    /** Writes <name>.gif to `out`; `width` scales it. */
    encode(out, { width, colors = 128, fps = 12 } = {}) {
      const list = frames.map((f) => `file '${f.file.replace(/\\/g, "/")}'\nduration ${f.seconds.toFixed(3)}`).join("\n");
      const concat = join(dir, "frames.txt");
      writeFileSync(concat, `${list}\nfile '${frames.at(-1).file.replace(/\\/g, "/")}'\n`);
      const file = join(out, `${name}.gif`);
      const scale = width ? `scale=${width}:-2:flags=lanczos,` : "";
      const r = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", concat,
        "-vf", `fps=${fps},${scale}split[a][b];[a]palettegen=max_colors=${colors}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`, file], { stdio: "inherit" });
      if (r.status !== 0) throw new Error("ffmpeg failed (is it on PATH?)");
      console.log(`  ${name}.gif ${(statSync(file).size / 1e6).toFixed(2)} MB (${this.seconds.toFixed(1)} s)`);
    },
  };
}
