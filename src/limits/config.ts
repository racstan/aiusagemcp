// The settings file: limits, whether to notify, and which limits already notified this period.
// It lives in the user's config dir (AIUSAGEMCP_CONFIG_DIR overrides it), so the MCP server and the
// dashboard share it.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DEFAULT_SETTINGS, type FiredState, type LimitSettings, parseSettings } from "./limits.js";

export function configDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = homedir()): string {
  if (env.AIUSAGEMCP_CONFIG_DIR) return env.AIUSAGEMCP_CONFIG_DIR;
  if (platform === "win32") return join(env.APPDATA || join(home, "AppData", "Roaming"), "aiusagemcp");
  if (platform === "darwin") return join(home, "Library", "Application Support", "aiusagemcp");
  return join(env.XDG_CONFIG_HOME || join(home, ".config"), "aiusagemcp");
}

export interface ConfigFile {
  settings: LimitSettings;
  fired: FiredState;
}

export interface ConfigStore {
  readonly path: string;
  /** Reads the file each time, so a change from the other process (dashboard or MCP server) is seen. */
  read(): ConfigFile;
  saveSettings(s: LimitSettings): LimitSettings;
  saveFired(f: FiredState): void;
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
      return { settings: structuredClone(DEFAULT_SETTINGS), fired: {} };
    }
    const o = (raw ?? {}) as { fired?: unknown };
    const s = parseSettings(raw);
    return { settings: typeof s === "string" ? structuredClone(DEFAULT_SETTINGS) : s, fired: parseFired(o.fired) };
  };
  const write = (c: ConfigFile) => {
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify({ notifications: c.settings.notifications, limits: c.settings.limits, fired: c.fired }, null, 2)}\n`);
    renameSync(tmp, path);
  };
  return {
    path,
    read,
    saveSettings(settings) {
      const cur = read();
      // drop fired records of removed limits; the check itself ignores records whose amount changed
      const fired = Object.fromEntries(Object.entries(cur.fired).filter(([id]) => settings.limits.some((l) => l.id === id)));
      write({ settings, fired });
      return settings;
    },
    saveFired(fired) {
      write({ settings: read().settings, fired });
    },
  };
}
