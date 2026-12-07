// The settings file: limits, whether to notify, the check interval, and which limits already notified (and told
// Claude Code) this period. The usage cache (usage-cache.json) sits next to it.
// It lives in the user's config dir (AIUSAGEMCP_CONFIG_DIR overrides it), so the MCP server and the
// dashboard share it.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DEFAULT_SETTINGS, type FiredState, type LimitSettings, type LimitStatus, parseSettings } from "./limits.js";

export function configDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = homedir()): string {
  if (env.AIUSAGEMCP_CONFIG_DIR) return env.AIUSAGEMCP_CONFIG_DIR;
  if (platform === "win32") return join(env.APPDATA || join(home, "AppData", "Roaming"), "aiusagemcp");
  if (platform === "darwin") return join(home, "Library", "Application Support", "aiusagemcp");
  return join(env.XDG_CONFIG_HOME || join(home, ".config"), "aiusagemcp");
}

export interface ConfigFile {
  settings: LimitSettings;
  /** Which limits already showed a system notification this period. */
  fired: FiredState;
  /** Which limits the Claude Code hook already reported this period (kept apart from `fired`, so each happens once). */
  hookFired: FiredState;
}

export interface ConfigStore {
  readonly path: string;
  /** Reads the file each time, so a change from the other process (dashboard or MCP server) is seen. */
  read(): ConfigFile;
  saveSettings(s: LimitSettings): LimitSettings;
  saveFired(f: FiredState): void;
  saveHookFired(f: FiredState): void;
}

/** The latest limit statuses, written after each refresh so the hook need not run ccusage on every prompt. */
export interface UsageCache {
  /** When the usage behind these statuses was read (ISO). */
  updatedAt: string;
  statuses: LimitStatus[];
}

export interface CacheStore {
  readonly path: string;
  read(): UsageCache | null;
  write(c: UsageCache): void;
}

function writeAtomic(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

export function createCacheStore(dir: string = configDir()): CacheStore {
  const path = join(dir, "usage-cache.json");
  return {
    path,
    read() {
      try {
        const o = JSON.parse(readFileSync(path, "utf8")) as Partial<UsageCache>;
        if (typeof o.updatedAt !== "string" || Number.isNaN(Date.parse(o.updatedAt)) || !Array.isArray(o.statuses)) return null;
        return { updatedAt: o.updatedAt, statuses: o.statuses };
      } catch {
        return null;
      }
    },
    write: (c) => writeAtomic(path, `${JSON.stringify(c)}\n`),
  };
}

function parseFired(v: unknown): FiredState {
  const out: FiredState = {};
  if (typeof v !== "object" || v === null) return out;
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    const r = x as { period?: unknown; amount?: unknown };
    if (typeof r?.period === "string" && typeof r.amount === "number") out[k] = { period: r.period, amount: r.amount };
  }
  return out;
}

export function createConfigStore(dir: string = configDir()): ConfigStore {
  const path = join(dir, "settings.json");
  const read = (): ConfigFile => {
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(path, "utf8"));
    } catch {
      return { settings: structuredClone(DEFAULT_SETTINGS), fired: {}, hookFired: {} };
    }
    const o = (raw ?? {}) as { fired?: unknown; hookFired?: unknown };
    const s = parseSettings(raw);
    return { settings: typeof s === "string" ? structuredClone(DEFAULT_SETTINGS) : s, fired: parseFired(o.fired), hookFired: parseFired(o.hookFired) };
  };
  const write = (c: ConfigFile) => {
    const { notifications, checkIntervalMinutes, claudeCodeHook, limits } = c.settings;
    writeAtomic(path, `${JSON.stringify({ notifications, checkIntervalMinutes, claudeCodeHook, limits, fired: c.fired, hookFired: c.hookFired }, null, 2)}\n`);
  };
  return {
    path,
    read,
    saveSettings(settings) {
      const cur = read();
      // drop fired records of removed limits; the check itself ignores records whose amount changed
      const keep = (f: FiredState) => Object.fromEntries(Object.entries(f).filter(([id]) => settings.limits.some((l) => l.id === id)));
      write({ settings, fired: keep(cur.fired), hookFired: keep(cur.hookFired) });
      return settings;
    },
    saveFired(fired) {
      write({ ...read(), fired });
    },
    saveHookFired(hookFired) {
      write({ ...read(), hookFired });
    },
  };
}
