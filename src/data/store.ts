// Keeps the latest normalised usage in memory. Refreshes on demand, optionally in the background, and keeps the
// last good data of every source when a refresh fails.
import { joinProjects, normalizeBlocks, normalizeClaudeSessions, normalizeUsage } from "./normalize.js";
import type { CcusageRunner } from "./runner.js";
import type { SourceError, UsageData, UsageResponse } from "./types.js";

export interface StoreOptions {
  runner: CcusageRunner;
  offline?: boolean;
  /** YYYY-MM-DD */
  since?: string;
  now?: () => Date;
  /** Called after every refresh (with the last good data, even when a source failed). */
  onRefresh?: (r: UsageResponse) => void;
}

export const BACKGROUND_REFRESH_MS = 5 * 60_000;
/** How often the background timer looks at whether the interval has passed. */
const BACKGROUND_TICK_MS = 15_000;

/** ccusage wants YYYYMMDD. */
const compactDate = (s: string): string => s.replace(/-/g, "");

export function ccusageArgs(opts: Pick<StoreOptions, "offline" | "since">): { usage: string[]; projects: string[]; blocks: string[]; hours: string[] } {
  const common = [...(opts.since ? ["--since", compactDate(opts.since)] : []), ...(opts.offline ? ["--offline"] : [])];
  return {
    usage: ["daily", "--json", "--sections", "daily,session", "--by-agent", ...common],
    projects: ["claude", "session", "--json", ...common],
    blocks: ["blocks", "--json", ...common],
    hours: ["blocks", "--json", "--session-length", "1", ...common],
  };
}

export interface UsageStore {
  get(): UsageResponse;
  refresh(): Promise<UsageResponse>;
  /** Refresh every `ms` (default 5 minutes; a function is asked each time, so the interval can change) until stopped. */
  startBackground(ms?: number | (() => number)): () => void;
}

export function createStore(opts: StoreOptions): UsageStore {
  const args = ccusageArgs(opts);
  const now = opts.now ?? (() => new Date());
  let usage: { daily: UsageData["daily"]; sessions: UsageData["sessions"] } = { daily: [], sessions: [] };
  let projects: ReturnType<typeof normalizeClaudeSessions> = new Map();
  let blocks: UsageData["blocks"] = [];
  let hours: UsageData["hours"] = [];
  let errors: SourceError[] = [];
  let updatedAt: string | null = null;
  let loaded = false;
  let inflight: Promise<UsageResponse> | null = null;

  const get = (): UsageResponse => ({
    data: { daily: usage.daily, sessions: joinProjects(usage.sessions, projects), blocks, hours },
    updatedAt,
    refreshing: inflight !== null,
    errors,
    loaded,
  });

  const refresh = (): Promise<UsageResponse> => {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const [u, p, b, h] = await Promise.allSettled([opts.runner(args.usage), opts.runner(args.projects), opts.runner(args.blocks), opts.runner(args.hours)]);
        const next: SourceError[] = [];
        const fail = (source: SourceError["source"], r: PromiseRejectedResult) =>
          next.push({ source, message: r.reason instanceof Error ? r.reason.message : String(r.reason) });
        if (u.status === "fulfilled") usage = normalizeUsage(u.value);
        else fail("usage", u);
        if (p.status === "fulfilled") projects = normalizeClaudeSessions(p.value);
        else fail("projects", p);
        if (b.status === "fulfilled") blocks = normalizeBlocks(b.value);
        else fail("blocks", b);
        if (h.status === "fulfilled") hours = normalizeBlocks(h.value).filter((x) => !x.isGap);
        else fail("hours", h);
        errors = next;
        if (next.length < 4) updatedAt = now().toISOString();
        loaded = true;
      } catch (e) {
        // a normaliser choked on an unexpected shape: keep the last good data and report it
        errors = [{ source: "usage", message: e instanceof Error ? e.message : String(e) }];
        loaded = true;
      } finally {
        inflight = null;
      }
      const r = get();
      try { opts.onRefresh?.(r); } catch { /* a listener must not break the refresh */ }
      return r;
    })();
    return inflight;
  };

  const startBackground = (ms: number | (() => number) = BACKGROUND_REFRESH_MS): (() => void) => {
    const interval = () => (typeof ms === "function" ? ms() : ms);
    // Wake often and compare with the interval as it is now, so a change (even from a day to a minute) applies at once.
    let last = Date.now();
    const t = setInterval(() => {
      if (Date.now() - last < interval()) return;
      last = Date.now();
      void refresh();
    }, Math.min(BACKGROUND_TICK_MS, interval()));
    t.unref();
    return () => clearInterval(t);
  };

  return { get, refresh, startBackground };
}
