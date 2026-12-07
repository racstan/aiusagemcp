// Adds or removes the aiusagemcp hook in Claude Code's settings.json (user or project). It only touches its own
// entry: other hooks, other events and every other setting stay as they are, and the old file is kept as .bak.
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** npx works the same in cmd, PowerShell, bash and zsh. */
export const HOOK_COMMAND = "npx -y aiusagemcp hook";
const EVENT = "UserPromptSubmit";
/** Claude Code's limit for the hook; ours gives up after a few seconds anyway. */
const HOOK_TIMEOUT_SECONDS = 20;

/** Claude Code's user settings (CLAUDE_CONFIG_DIR moves its folder), or the project's with `project`. */
export function claudeSettingsPath(opts: { project?: boolean; env?: NodeJS.ProcessEnv; home?: string; cwd?: string } = {}): string {
  if (opts.project) return join(opts.cwd ?? process.cwd(), ".claude", "settings.json");
  const env = opts.env ?? process.env;
  return join(env.CLAUDE_CONFIG_DIR || join(opts.home ?? homedir(), ".claude"), "settings.json");
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** Our entry: any command that runs `aiusagemcp hook` (via npx, a global install or a pinned version). */
export const isOurCommand = (c: unknown): boolean => typeof c === "string" && /(^|[\s/\\])aiusagemcp(@\S+)?\s+hook\s*$/.test(c.trim());

const isOurHook = (h: unknown): boolean => isObj(h) && isOurCommand(h.command);

function load(path: string): { ok: true; settings: Json; existed: boolean } | { ok: false; error: string } {
  if (!existsSync(path)) return { ok: true, settings: {}, existed: false };
  try {
    const raw = readFileSync(path, "utf8").replace(/^﻿/, "");
    const v: unknown = raw.trim() === "" ? {} : JSON.parse(raw);
    if (!isObj(v)) return { ok: false, error: `${path} does not hold a JSON object, so it was left alone.` };
    return { ok: true, settings: v, existed: true };
  } catch {
    return { ok: false, error: `${path} is not valid JSON, so it was left alone. Fix it and run this again.` };
  }
}

function save(path: string, settings: Json, existed: boolean): void {
  mkdirSync(dirname(path), { recursive: true });
  if (existed) copyFileSync(path, `${path}.bak`);
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(settings, null, 2)}\n`);
  renameSync(tmp, path);
}

const groups = (settings: Json): unknown[] => {
  const hooks = settings.hooks;
  const list = isObj(hooks) ? hooks[EVENT] : undefined;
  return Array.isArray(list) ? list : [];
};
const groupHooks = (g: unknown): unknown[] => (isObj(g) && Array.isArray(g.hooks) ? g.hooks : []);
const hasOurs = (settings: Json): boolean => groups(settings).some((g) => groupHooks(g).some(isOurHook));

/** Whether the hook is in this settings file. */
export function isHookInstalled(path: string): boolean {
  const r = load(path);
  return r.ok && hasOurs(r.settings);
}

export interface HookChange {
  ok: boolean;
  changed: boolean;
  message: string;
}

export function installHook(path: string): HookChange {
  const r = load(path);
  if (!r.ok) return { ok: false, changed: false, message: r.error };
  const { settings } = r;
  if (hasOurs(settings)) return { ok: true, changed: false, message: `The aiusagemcp hook is already in ${path}.` };
  if (settings.hooks !== undefined && !isObj(settings.hooks)) return { ok: false, changed: false, message: `"hooks" in ${path} is not an object, so it was left alone.` };
  if (isObj(settings.hooks) && settings.hooks[EVENT] !== undefined && !Array.isArray(settings.hooks[EVENT])) {
    return { ok: false, changed: false, message: `"hooks.${EVENT}" in ${path} is not a list, so it was left alone.` };
  }
  const hooks: Json = isObj(settings.hooks) ? { ...settings.hooks } : {};
  hooks[EVENT] = [...groups(settings), { hooks: [{ type: "command", command: HOOK_COMMAND, timeout: HOOK_TIMEOUT_SECONDS }] }];
  save(path, { ...settings, hooks }, r.existed);
  return { ok: true, changed: true, message: `Added the aiusagemcp hook to ${path}.${r.existed ? ` The old file is kept as ${path}.bak.` : ""} Claude Code picks it up in new sessions.` };
}

export function uninstallHook(path: string): HookChange {
  const r = load(path);
  if (!r.ok) return { ok: false, changed: false, message: r.error };
  const { settings } = r;
  if (!hasOurs(settings)) return { ok: true, changed: false, message: `The aiusagemcp hook is not in ${path}.` };
  const kept = groups(settings)
    .map((g) => (isObj(g) && Array.isArray(g.hooks) ? { ...g, hooks: g.hooks.filter((h) => !isOurHook(h)) } : g))
    .filter((g) => !(isObj(g) && Array.isArray(g.hooks) && g.hooks.length === 0));
  const hooks = { ...(settings.hooks as Json) };
  if (kept.length > 0) hooks[EVENT] = kept;
  else delete hooks[EVENT];
  const next: Json = { ...settings };
  if (Object.keys(hooks).length > 0) next.hooks = hooks;
  else delete next.hooks;
  save(path, next, true);
  return { ok: true, changed: true, message: `Removed the aiusagemcp hook from ${path}. The old file is kept as ${path}.bak.` };
}
