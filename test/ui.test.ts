import { describe, expect, it } from "vitest";
import { DEFAULT_DETAIL } from "../src/data/detailed.js";
import { DEFAULT_FILTERS } from "../src/data/filter.js";
import { flattenDaily } from "../src/data/filter.js";
import { normalizeUsage } from "../src/data/normalize.js";
import { niceScale, bucketLabel, compactMoney } from "../src/ui/charts.js";
import { foldKeys, makeColors } from "../src/ui/colors.js";
import { formatHash, parseHash } from "../src/ui/route.js";
import { parseTheme, resolveTheme } from "../src/ui/theme.js";
import { fixture } from "./helpers.js";

describe("route", () => {
  it("round-trips page and filters through the hash", () => {
    const f = { ...DEFAULT_FILTERS, range: "custom" as const, from: "2026-01-01", to: "2026-02-01", agents: ["claude", "codex"], models: ["m1"], text: "a b", minCost: 5 };
    const hash = formatHash("sessions", f);
    expect(hash).toBe("#/sessions?range=custom&from=2026-01-01&to=2026-02-01&agents=claude,codex&models=m1&q=a+b&min=5");
    expect(parseHash(hash)).toEqual({ page: "sessions", filters: f, detail: DEFAULT_DETAIL });
  });
  it("uses defaults for an empty or bad hash", () => {
    expect(parseHash("")).toEqual({ page: "overview", filters: DEFAULT_FILTERS, detail: DEFAULT_DETAIL });
    expect(parseHash("#/nowhere?range=bogus&from=x&min=-3").filters).toEqual(DEFAULT_FILTERS);
    expect(formatHash("overview", DEFAULT_FILTERS)).toBe("#/overview");
  });
});

describe("detailed route", () => {
  it("keeps the Detailed usage window in the hash", () => {
    const d = { preset: "custom" as const, from: "2026-12-01T09:00", to: "2026-12-02T17:30" };
    const hash = formatHash("detailed", DEFAULT_FILTERS, d);
    expect(hash).toBe("#/detailed?dr=custom&df=2026-12-01T09:00&dt=2026-12-02T17:30");
    expect(parseHash(hash).detail).toEqual(d);
    expect(parseHash("#/detailed?dr=5h")).toMatchObject({ page: "detailed", detail: { preset: "5h" } });
    expect(formatHash("detailed", DEFAULT_FILTERS)).toBe("#/detailed");
    expect(parseHash("#/detailed?dr=nope").detail).toEqual(DEFAULT_DETAIL);
  });
});

describe("colours", () => {
  const flat = flattenDaily(normalizeUsage(fixture("usage.json")).daily);
  it("follows the entity by all-time cost, not by view", () => {
    const c = makeColors(flat, []);
    expect(c.agent("claude")).toBe("var(--c1)");
    expect(c.agent("codex")).toBe("var(--c2)");
    expect(c.agent("never-seen")).toBe("var(--other)");
  });
  it("folds more than eight series into Other", () => {
    const keys = Array.from({ length: 12 }, (_, i) => `k${i}`);
    expect(foldKeys(keys)).toEqual({ shown: keys.slice(0, 7), hasOther: true });
    expect(foldKeys(keys.slice(0, 8)).hasOther).toBe(false);
  });
});

describe("chart helpers", () => {
  it("picks tidy axes and labels", () => {
    expect(niceScale(0).max).toBe(1);
    expect(niceScale(153).max).toBe(200);
    expect(compactMoney(0)).toBe("$0");
    expect(compactMoney(1500)).toBe("$1.5K");
    expect(bucketLabel("2026-12-05", "day")).toBe("Dec 5");
    expect(bucketLabel("2026-12-01", "month")).toBe("Dec 1–31");
    expect(bucketLabel("2026-02-01", "month", true)).toBe("Feb 1–28, 2026");
    expect(bucketLabel("2026-11-30", "week")).toBe("Nov 30 – Dec 6");
    expect(bucketLabel("2026-12-07", "week")).toBe("Dec 7–13");
    expect(bucketLabel("2026-12-28", "week", true)).toBe("Dec 28 – Jan 3, 2027");
  });
});

describe("theme", () => {
  it("parses and resolves", () => {
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("nonsense")).toBe("system");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });
});

import { parseMotion } from "../src/ui/motion.js";
describe("motion setting", () => {
  it("is off unless saved as on", () => {
    expect(parseMotion(null)).toBe(false);
    expect(parseMotion("off")).toBe(false);
    expect(parseMotion("yes")).toBe(false);
    expect(parseMotion("on")).toBe(true);
  });
});

import { parsePref } from "../src/ui/prefs.js";
describe("settings", () => {
  it("optional cards are off unless saved as on", () => {
    expect(parsePref(null)).toBe(false);
    expect(parsePref("on")).toBe(true);
  });
  it("has its own page in the address", () => {
    expect(parseHash("#/settings").page).toBe("settings");
  });
});
