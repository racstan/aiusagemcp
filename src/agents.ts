// The AI agents whose prompt hook aiusagemcp can print for and install into. Each agent is only an output
// formatter plus an installer target; the shared logic (cache, once per period, budget, never fail) is in hook.ts.
// Formats are from each agent's own docs (URLs in the README table).
import { homedir } from "node:os";
import { join } from "node:path";

export const AGENT_IDS = ["claude", "codex", "gemini", "vscode"] as const;
export type AgentId = (typeof AGENT_IDS)[number];
export const isAgentId = (v: unknown): v is AgentId => (AGENT_IDS as readonly string[]).includes(v as string);

export interface PathOpts { env?: NodeJS.ProcessEnv; home?: string }

export interface AgentDef {
  id: AgentId;
  name: string;
  /** The agent's own name for the event that runs before a prompt is sent. */
  event: string;
  /** Hooks go in a list of groups (`{ hooks: [...] }`) or directly in the list. */
  shape: "nested" | "flat";
  /** The agent's folder (its existence is what `hook install --all` looks for). */
  dir(o?: PathOpts): string;
  /** The user-level file the hook is written to. */
  file(o?: PathOpts): string;
  /** Extra top-level keys for a newly created file. */
  fileDefaults?: Record<string, unknown>;
  /** Extra keys on our hook entry (the agent's own timeout field and unit, a name, ...). */
  entryExtra: Record<string, unknown>;
  /** Extra keys on our group (nested shape only). */
  groupExtra?: Record<string, unknown>;
  /** The JSON this agent documents for "show this to the user, and tell the model". */
  output(userMessage: string, modelContext: string): unknown;
}

const env = (o?: PathOpts) => o?.env ?? process.env;
const home = (o?: PathOpts) => o?.home ?? homedir();

export const AGENTS: Record<AgentId, AgentDef> = {
  claude: {
    id: "claude", name: "Claude Code", event: "UserPromptSubmit", shape: "nested",
    dir: (o) => env(o).CLAUDE_CONFIG_DIR || join(home(o), ".claude"),
    file: (o) => join(env(o).CLAUDE_CONFIG_DIR || join(home(o), ".claude"), "settings.json"),
    entryExtra: { timeout: 20 }, // seconds
    output: (systemMessage, additionalContext) => ({ systemMessage, hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext } }),
  },
  codex: {
    id: "codex", name: "Codex CLI", event: "UserPromptSubmit", shape: "nested",
    dir: (o) => env(o).CODEX_HOME || join(home(o), ".codex"),
    file: (o) => join(env(o).CODEX_HOME || join(home(o), ".codex"), "hooks.json"),
    entryExtra: {},
    output: (systemMessage, additionalContext) => ({ systemMessage, hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext } }),
  },
  gemini: {
    id: "gemini", name: "Gemini CLI", event: "BeforeAgent", shape: "nested",
    dir: (o) => join(home(o), ".gemini"),
    file: (o) => join(home(o), ".gemini", "settings.json"),
    entryExtra: { name: "aiusagemcp", timeout: 20000 }, // milliseconds
    groupExtra: { matcher: "*" },
    output: (systemMessage, additionalContext) => ({ systemMessage, hookSpecificOutput: { hookEventName: "BeforeAgent", additionalContext } }),
  },
  vscode: {
    id: "vscode", name: "VS Code (Copilot agent)", event: "UserPromptSubmit", shape: "flat",
    dir: (o) => env(o).COPILOT_HOME || join(home(o), ".copilot"),
    file: (o) => join(env(o).COPILOT_HOME || join(home(o), ".copilot"), "hooks", "aiusagemcp.json"),
    fileDefaults: { version: 1 },
    entryExtra: { timeout: 20 }, // seconds
    // VS Code documents systemMessage ("a warning message shown to the user") but no additionalContext for this event
    output: (systemMessage) => ({ systemMessage }),
  },
};

/** What the user types to put the hook in (and what the dashboard shows). */
/** After `npm install -g aiusagewebmcp` (the hook then starts fast; through npx every prompt waits a few seconds). */
export const installCommandFor = (id: AgentId): string => `aiusagewebmcp hook install --agent ${id}`;
