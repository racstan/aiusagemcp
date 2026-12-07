// Pure: the location hash holds the page and every filter, so links keep them.
//   #/sessions?range=custom&from=2026-01-01&to=2026-02-01&agents=claude,codex&models=a,b&q=text&min=5
//   #/detailed?dr=custom&df=2026-01-01T09:00&dt=2026-01-01T17:30   (Detailed usage has its own time window)
import { DEFAULT_DETAIL, DETAIL_PRESETS, type DetailChoice, type DetailPreset } from "../data/detailed.js";
import { DEFAULT_FILTERS, type Filters, type RangePreset } from "../data/filter.js";

export type PageName = "overview" | "agents" | "models" | "projects" | "sessions" | "detailed" | "settings";
export const PAGES: PageName[] = ["overview", "detailed", "sessions", "agents", "models", "projects", "settings"];
export const PAGE_TITLES: Record<PageName, string> = {
  overview: "Overview", agents: "Agents", models: "Models", projects: "Projects", sessions: "Sessions", detailed: "Detailed usage", settings: "Settings",
};

export interface Loc {
  page: PageName;
  filters: Filters;
  /** The Detailed usage page's own time window. */
  detail: DetailChoice;
}

const RANGES: RangePreset[] = ["7d", "30d", "90d", "month", "all", "custom"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const list = (v: string | null): string[] => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);

export function parseHash(hash: string): Loc {
  const raw = hash.replace(/^#/, "");
  const qi = raw.indexOf("?");
  const path = (qi < 0 ? raw : raw.slice(0, qi)).replace(/^\/+/, "").split("/")[0] ?? "";
  const q = new URLSearchParams(qi < 0 ? "" : raw.slice(qi + 1));
  const page = (PAGES as string[]).includes(path) ? (path as PageName) : "overview";
  const range = q.get("range");
  const from = q.get("from") ?? "";
  const to = q.get("to") ?? "";
  const min = Number(q.get("min"));
  const dr = q.get("dr");
  const df = q.get("df") ?? "";
  const dt = q.get("dt") ?? "";
  const preset = DETAIL_PRESETS.includes(dr as DetailPreset) ? (dr as DetailPreset) : DEFAULT_DETAIL.preset;
  return {
    page,
    detail: { preset, from: preset === "custom" && DATETIME.test(df) ? df : "", to: preset === "custom" && DATETIME.test(dt) ? dt : "" },
    filters: {
      range: RANGES.includes(range as RangePreset) ? (range as RangePreset) : DEFAULT_FILTERS.range,
      from: DATE.test(from) ? from : "",
      to: DATE.test(to) ? to : "",
      agents: list(q.get("agents")),
      models: list(q.get("models")),
      text: q.get("q") ?? "",
      minCost: Number.isFinite(min) && min > 0 ? min : 0,
    },
  };
}

export function formatHash(page: PageName, f: Filters, detail: DetailChoice = DEFAULT_DETAIL): string {
  const q = new URLSearchParams();
  if (page === "detailed") {
    if (detail.preset !== DEFAULT_DETAIL.preset) q.set("dr", detail.preset);
    if (detail.preset === "custom") {
      if (detail.from) q.set("df", detail.from);
      if (detail.to) q.set("dt", detail.to);
    }
  }
  if (f.range !== DEFAULT_FILTERS.range) q.set("range", f.range);
  if (f.range === "custom") {
    if (f.from) q.set("from", f.from);
    if (f.to) q.set("to", f.to);
  }
  if (f.agents.length) q.set("agents", f.agents.join(","));
  if (f.models.length) q.set("models", f.models.join(","));
  if (f.text) q.set("q", f.text);
  if (f.minCost > 0) q.set("min", String(f.minCost));
  const s = q.toString().replace(/%2C/g, ",").replace(/%3A/g, ":");
  return `#/${page}${s ? `?${s}` : ""}`;
}
