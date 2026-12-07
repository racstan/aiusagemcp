import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { CcusageRunner } from "../src/data/runner.js";

export const fixture = (name: string): unknown => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), "utf8"));

/** A fake ccusage that answers from the fixtures; `fail` makes a source reject. */
export function fakeRunner(fail: string[] = []): CcusageRunner & { calls: string[][] } {
  const calls: string[][] = [];
  const run = (async (args: string[]) => {
    calls.push(args);
    const which = args[0] === "daily" ? "usage" : args[0] === "claude" ? "projects" : args.includes("--session-length") ? "hours" : "blocks";
    if (fail.includes(which)) throw new Error(`ccusage ${args[0]} failed: boom`);
    return fixture(which === "usage" ? "usage.json" : which === "projects" ? "claude-session.json" : which === "hours" ? "hours.json" : "blocks.json");
  }) as CcusageRunner & { calls: string[][] };
  run.calls = calls;
  return run;
}
