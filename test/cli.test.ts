import { describe, expect, it } from "vitest";
import { parseArgs } from "../src/args.js";
import { normalizeUsage } from "../src/data/normalize.js";
import { buildSummary, renderSummary, useColor } from "../src/summary.js";
import { fixture } from "./helpers.js";

describe("parseArgs", () => {
  it("defaults to the MCP server", () => {
    expect(parseArgs([])).toMatchObject({ command: "mcp", open: true, offline: false, port: undefined, error: undefined });
  });
  it("reads commands and flags", () => {
    expect(parseArgs(["summary", "--json", "--offline", "--since", "2026-01-31"])).toMatchObject({ command: "summary", json: true, offline: true, since: "2026-01-31" });
    expect(parseArgs(["dashboard", "--port=5000", "--no-open"])).toMatchObject({ command: "dashboard", port: 5000, open: false });
    expect(parseArgs(["--help"]).command).toBe("help");
    expect(parseArgs(["test-notification"]).command).toBe("test-notification");
    expect(parseArgs(["mcp", "--offline"])).toMatchObject({ command: "mcp", offline: true });
    expect(parseArgs(["summary", "-v"]).command).toBe("version");
  });
  it("reads the hook command", () => {
    expect(parseArgs(["hook"])).toMatchObject({ command: "hook", hookAction: "run", project: false, error: undefined });
    expect(parseArgs(["hook", "install", "--project"])).toMatchObject({ command: "hook", hookAction: "install", project: true });
    expect(parseArgs(["hook", "uninstall"])).toMatchObject({ hookAction: "uninstall" });
    expect(parseArgs(["install"]).error).toMatch(/Unknown command/);
    expect(parseArgs(["summary", "install"]).error).toBeDefined();
  });
  it("listens on 127.0.0.1 unless --host is given", () => {
    expect(parseArgs([]).host).toBe("127.0.0.1");
    expect(parseArgs(["--host", "0.0.0.0"]).host).toBe("0.0.0.0");
    expect(parseArgs(["--host"]).error).toMatch(/--host/);
    expect(parseArgs(["--host", "--no-open"]).error).toMatch(/--host/);
  });
  it("reports bad input", () => {
    expect(parseArgs(["--port", "abc"]).error).toMatch(/--port/);
    expect(parseArgs(["--since", "yesterday"]).error).toMatch(/--since/);
    expect(parseArgs(["--wat"]).error).toMatch(/Unknown flag/);
    expect(parseArgs(["nope"]).error).toMatch(/Unknown command/);
  });
});

describe("summary", () => {
  const { daily } = normalizeUsage(fixture("usage.json"));
  const model = buildSummary({ daily, sessions: [], blocks: [], hours: [] }, "2026-12-04");
  it("totals periods, agents and models", () => {
    expect(model.periods.map((p) => [p.label, +p.cost.toFixed(2)])).toEqual([
      ["Today", 4.2], ["This week", 29.8], ["This month", 29.8], ["Last 30 days", 29.8], ["All time", 29.8],
    ]);
    expect(model.agents[0]).toMatchObject({ key: "claude" });
    expect(model.models.length).toBeLessThanOrEqual(5);
  });
  it("renders plain text without colour codes when asked", () => {
    const text = renderSummary(model, false);
    expect(text).not.toContain("\x1b[");
    expect(text).toContain("$29.80");
    expect(renderSummary(model, true)).toContain("\x1b[");
  });
  it("respects NO_COLOR", () => {
    expect(useColor({ NO_COLOR: "1" }, true)).toBe(false);
    expect(useColor({}, true)).toBe(true);
    expect(useColor({}, false)).toBe(false);
  });
});
