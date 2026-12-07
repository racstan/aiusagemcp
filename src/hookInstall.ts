// Adds or removes the aiusagemcp hook in an agent's user-level hook file (Claude Code settings.json, Codex hooks.json,
// Gemini CLI settings.json, a file in ~/.copilot/hooks for VS Code). It only touches its own entry: other hooks, other
// events and every other setting stay as they are, and the old file is kept as .bak.
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { AGENTS, AGENT_IDS, type AgentDef, type AgentId, type PathOpts, installCommandFor } from "./agents.js";

/** npx works the same in cmd, PowerShell, bash and zsh. */
export const hookCommand = (agent: AgentId): string => `npx -y aiusagewebmcp hook --agent ${agent}`;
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

export function installHook(path: string, agent: AgentId = "claude"): HookChange {
  const a = AGENTS[agent];
  const r = load(path);
  if (!r.ok) return { ok: false, changed: false, message: r.error };
  const { settings } = r;
  if (hasOurs(settings, a)) return { ok: true, changed: false, message: `The aiusagemcp hook is already in ${path}.` };
  if (settings.hooks !== undefined && !isObj(settings.hooks)) return { ok: false, changed: false, message: `"hooks" in ${path} is not an object, so it was left alone.` };
  if (isObj(settings.hooks) && settings.hooks[a.event] !== undefined && !Array.isArray(settings.hooks[a.event])) {
    return { ok: false, changed: false, message: `"hooks.${a.event}" in ${path} is not a list, so it was left alone.` };
  }
  const hook = { type: "command", command: hookCommand(agent), ...a.entryExtra };
  const hooks: Json = isObj(settings.hooks) ? { ...settings.hooks } : {};
  hooks[a.event] = [...entries(settings, a), a.shape === "flat" ? hook : { ...a.groupExtra, hooks: [hook] }];
  save(path, { ...(r.existed ? {} : a.fileDefaults), ...settings, hooks }, r.existed);
  return { ok: true, changed: true, message: `Added the aiusagemcp hook for ${a.name} to ${path}.${r.existed ? ` The old file is kept as ${path}.bak.` : ""} ${a.name} picks it up in new sessions.` };
}

export function uninstallHook(path: string, agent: AgentId = "claude"): HookChange {
  const a = AGENTS[agent];
  const r = load(path);
  if (!r.ok) return { ok: false, changed: false, message: r.error };
  const { settings } = r;
  if (!hasOurs(settings, a)) return { ok: true, changed: false, message: `The aiusagemcp hook is not in ${path}.` };
  const kept = a.shape === "flat"
    ? entries(settings, a).filter((e) => !isOurHook(e))
    : entries(settings, a)
        .map((g) => (isObj(g) && Array.isArray(g.hooks) ? { ...g, hooks: g.hooks.filter((h) => !isOurHook(h)) } : g))
        .filter((g) => !(isObj(g) && Array.isArray(g.hooks) && g.hooks.length === 0));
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
