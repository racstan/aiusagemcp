// Runs the ccusage CLI (v20 has no library exports) and parses its JSON.
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

/** Runs ccusage with these arguments and returns the parsed JSON. Injectable so tests use fixtures. */
export type CcusageRunner = (args: string[]) => Promise<unknown>;

export function resolveCcusageCli(): string {
  const require = createRequire(import.meta.url);
  return join(dirname(require.resolve("ccusage/package.json")), "src", "cli.js");
}

export function createCcusageRunner(timeoutMs = 120_000): CcusageRunner {
  const cli = resolveCcusageCli();
  return (args) =>
    new Promise((resolve, reject) => {
      execFile(
        process.execPath,
        [cli, ...args],
        { maxBuffer: 64 * 1024 * 1024, timeout: timeoutMs, windowsHide: true, env: { ...process.env, NO_COLOR: "1" } },
        (err, stdout, stderr) => {
          if (err) {
            const detail = String(stderr || "").trim().split("\n").slice(-3).join(" ").slice(0, 300);
            return reject(new Error(`ccusage ${args[0] ?? ""} failed: ${detail || err.message}`));
          }
          try {
            resolve(JSON.parse(stdout));
          } catch {
            reject(new Error(`ccusage ${args[0] ?? ""} did not return JSON`));
          }
        },
      );
    });
}
