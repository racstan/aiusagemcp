// Adds or removes the aiusagemcp hook in an agent's user-level hook file (Claude Code settings.json, Codex hooks.json,
// Gemini CLI settings.json, a file in ~/.copilot/hooks for VS Code). It only touches its own entry: other hooks, other
// events and every other setting stay as they are, and the old file is kept as .bak.
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { AGENTS, AGENT_IDS, type AgentDef, type AgentId, type PathOpts, installCommandFor } from "./agents.js";

/** Whether `aiusagewebmcp` is installed as a command (npm install -g), looking through PATH. npx puts the package's own
 * folder on PATH while it runs, so folders in npx's cache (_npx) do not count. */
export function hasGlobalCommand(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): boolean {
  const names = platform === "win32" ? ["aiusagewebmcp.cmd", "aiusagewebmcp.exe", "aiusagewebmcp"] : ["aiusagewebmcp"];
  const path = env.PATH ?? env.Path ?? "";
  return path.split(platform === "win32" ? ";" : ":").some((dir) => dir !== "" && !/[\\/]_npx[\\/]/.test(dir) && names.some((n) => existsSync(join(dir, n))));
}

/** The command written into an agent's hook file. The installed command starts in well under a second; npx works
 * everywhere (cmd, PowerShell, bash, zsh) but checks npm on every prompt, which adds a few seconds. */
export const hookCommand = (agent: AgentId, global: boolean = hasGlobalCommand()): string =>
  global ? `aiusagewebmcp hook --agent ${agent}` : `npx -y aiusagewebmcp hook --agent ${agent}`;
/** Said after installing the npx form. */
export const NPX_HINT = "Each prompt waits a few seconds while npx checks npm. For a faster hook, install it with `npm install -g aiusagewebmcp` and run `aiusagewebmcp hook install` again.";
/** What was written before other agents were supported (Claude Code only); still recognised as ours. */
export const HOOK_COMMAND = "npx -y aiusagewebmcp hook";

/** Claude Code's user settings (CLAUDE_CONFIG_DIR moves its folder), or the project's with `project`. */
export function claudeSettingsPath(opts: { project?: boolean; env?: NodeJS.ProcessEnv; home?: string; cwd?: string } = {}): string {
  if (opts.project) return join(opts.cwd ?? process.cwd(), ".claude", "settings.json");
  return AGENTS.claude.file(opts);
}

/** The user-level hook file of an agent (each agent's home-dir env variable, where documented, is respected). */
export const agentHookPath = (agent: AgentId, opts: PathOpts = {}): string => AGENTS[agent].file(opts);

/** The agents whose config folder exists (what `hook install --all` installs for). */
export const detectAgents = (opts: PathOpts = {}): AgentId[] => AGENT_IDS.filter((id) => existsSync(AGENTS[id].dir(opts)));

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** Our entry: any command that runs `aiusagemcp hook` or `aiusagewebmcp hook` (via npx, a global install or a pinned version), with or without --agent. */
export const isOurCommand = (c: unknown): boolean => typeof c === "string" && /(^|[\s/\\])aiusage(?:web)?mcp(@\S+)?\s+hook(\s+--agent[\s=]\w+)?\s*$/.test(c.trim());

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

const entries = (settings: Json, a: AgentDef): unknown[] => {
  const hooks = settings.hooks;
  const list = isObj(hooks) ? hooks[a.event] : undefined;
  return Array.isArray(list) ? list : [];
};
const groupHooks = (g: unknown): unknown[] => (isObj(g) && Array.isArray(g.hooks) ? g.hooks : []);
const hasOurs = (settings: Json, a: AgentDef): boolean => entries(settings, a).some((e) => (a.shape === "flat" ? isOurHook(e) : groupHooks(e).some(isOurHook)));
const ourCommands = (settings: Json, a: AgentDef): string[] =>
  entries(settings, a).flatMap((e) => (a.shape === "flat" ? [e] : groupHooks(e))).filter(isOurHook).map((h) => (h as Json).command as string);
/** Our entries taken out, empty groups dropped (other hooks stay as they are). */
const withoutOurs = (settings: Json, a: AgentDef): unknown[] =>
  a.shape === "flat"
    ? entries(settings, a).filter((e) => !isOurHook(e))
    : entries(settings, a)
        .map((g) => (isObj(g) && Array.isArray(g.hooks) ? { ...g, hooks: g.hooks.filter((h) => !isOurHook(h)) } : g))
        .filter((g) => !(isObj(g) && Array.isArray(g.hooks) && g.hooks.length === 0));

/** Whether the hook is in this file (for this agent; Claude Code by default). */
export function isHookInstalled(path: string, agent: AgentId = "claude"): boolean {
  const r = load(path);
  return r.ok && hasOurs(r.settings, AGENTS[agent]);
}

export interface HookChange {
  ok: boolean;
  changed: boolean;
  message: string;
}

export function installHook(path: string, agent: AgentId = "claude", command: string = hookCommand(agent)): HookChange {
  const a = AGENTS[agent];
  const r = load(path);
  if (!r.ok) return { ok: false, changed: false, message: r.error };
  const { settings } = r;
  const hint = command.startsWith("npx ") ? ` ${NPX_HINT}` : "";
  const mine = ourCommands(settings, a);
  if (mine.length === 1 && mine[0] === command) return { ok: true, changed: false, message: `The aiusagemcp hook is already in ${path}.${hint}` };
  if (settings.hooks !== undefined && !isObj(settings.hooks)) return { ok: false, changed: false, message: `"hooks" in ${path} is not an object, so it was left alone.` };
  if (isObj(settings.hooks) && settings.hooks[a.event] !== undefined && !Array.isArray(settings.hooks[a.event])) {
    return { ok: false, changed: false, message: `"hooks.${a.event}" in ${path} is not a list, so it was left alone.` };
  }
  // an older entry (say, the npx form before a global install) is replaced, not doubled
  const hook = { type: "command", command, ...a.entryExtra };
  const hooks: Json = isObj(settings.hooks) ? { ...settings.hooks } : {};
  hooks[a.event] = [...withoutOurs(settings, a), a.shape === "flat" ? hook : { ...a.groupExtra, hooks: [hook] }];
  save(path, { ...(r.existed ? {} : a.fileDefaults), ...settings, hooks }, r.existed);
  const verb = mine.length > 0 ? "Updated" : "Added";
  return { ok: true, changed: true, message: `${verb} the aiusagemcp hook for ${a.name} in ${path}.${r.existed ? ` The old file is kept as ${path}.bak.` : ""} ${a.name} picks it up in new sessions.${hint}` };
}

export function uninstallHook(path: string, agent: AgentId = "claude"): HookChange {
  const a = AGENTS[agent];
  const r = load(path);
  if (!r.ok) return { ok: false, changed: false, message: r.error };
  const { settings } = r;
  if (!hasOurs(settings, a)) return { ok: true, changed: false, message: `The aiusagemcp hook is not in ${path}.` };
  const kept = withoutOurs(settings, a);
  const hooks = { ...(settings.hooks as Json) };
  if (kept.length > 0) hooks[a.event] = kept;
  else delete hooks[a.event];
  const next: Json = { ...settings };
  if (Object.keys(hooks).length > 0) next.hooks = hooks;
  else delete next.hooks;
  save(path, next, true);
  return { ok: true, changed: true, message: `Removed the aiusagemcp hook for ${a.name} from ${path}. The old file is kept as ${path}.bak.` };
}

export interface AgentHookStatus {
  id: AgentId;
  name: string;
  installed: boolean;
  installCommand: string;
}

/** Per agent: whether the hook is in its user-level file. `paths` overrides the files (tests point them at a temp dir). */
export function agentHookStatuses(paths: Partial<Record<AgentId, string>> = {}): AgentHookStatus[] {
  return AGENT_IDS.map((id) => ({ id, name: AGENTS[id].name, installed: isHookInstalled(paths[id] ?? agentHookPath(id), id), installCommand: installCommandFor(id) }));
}
