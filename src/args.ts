// Command-line parsing (no library): `aiusagemcp [mcp|dashboard|summary|test-notification|hook] [flags]`.
import { AGENT_IDS, type AgentId, isAgentId } from "./agents.js";

export interface CliOptions {
  command: "mcp" | "dashboard" | "summary" | "test-notification" | "hook" | "help" | "version";
  /** `hook` alone is what an agent runs; `hook install` and `hook uninstall` edit the agent's user-level hook file. */
  hookAction: "run" | "install" | "uninstall";
  /** (hook) which agent's format and files; claude when not given, so existing installs keep working */
  agent: AgentId;
  /** (hook install/uninstall) every supported agent whose config folder exists */
  all: boolean;
  /** (hook install/uninstall, Claude Code only) use ./.claude/settings.json instead of your user settings */
  project: boolean;
  port: number | undefined;
  /** Address to listen on; 127.0.0.1 unless --host is given (0.0.0.0 inside Docker). */
  host: string;
  open: boolean;
  offline: boolean;
  /** YYYY-MM-DD */
  since: string | undefined;
  json: boolean;
  demo: boolean;
  error: string | undefined;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseArgs(argv: string[]): CliOptions {
  const o: CliOptions = { command: "mcp", hookAction: "run", agent: "claude", all: false, project: false, port: undefined, host: "127.0.0.1", open: true, offline: false, since: undefined, json: false, demo: false, error: undefined };
  const args = [...argv];
  let sawCommand = false;
  while (args.length > 0) {
    const a = args.shift()!;
    const [flag, inline] = a.startsWith("--") && a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, undefined];
    const value = (): string | undefined => inline ?? args.shift();
    switch (flag) {
      case "-h": case "--help": o.command = "help"; break;
      case "-v": case "--version": o.command = "version"; break;
      case "--no-open": o.open = false; break;
      case "--offline": o.offline = true; break;
      case "--json": o.json = true; break;
      case "--demo": o.demo = true; break;
      case "--project": o.project = true; break;
      case "--all": o.all = true; break;
      case "--agent": {
        const v = value();
        if (v && isAgentId(v)) o.agent = v;
        else o.error ??= `--agent needs one of ${AGENT_IDS.join(", ")} (got ${v ?? "nothing"})`;
        break;
      }
      case "--port": {
        const v = value();
        const n = Number(v);
        if (!v || !Number.isInteger(n) || n < 1 || n > 65535) o.error ??= `--port needs a number from 1 to 65535 (got ${v ?? "nothing"})`;
        else o.port = n;
        break;
      }
      case "--host": {
        const v = value();
        if (!v || v.startsWith("-")) o.error ??= `--host needs an address such as 0.0.0.0 (got ${v ?? "nothing"})`;
        else o.host = v;
        break;
      }
      case "--since": {
        const v = value();
        if (!v || !DATE.test(v)) o.error ??= `--since needs a date like 2026-01-31 (got ${v ?? "nothing"})`;
        else o.since = v;
        break;
      }
      case "install": case "uninstall":
        if (o.command === "hook" && o.hookAction === "run") o.hookAction = flag;
        else o.error ??= `Unknown command "${a}"`;
        break;
      case "mcp": case "dashboard": case "summary": case "test-notification": case "hook":
        if (sawCommand) o.error ??= `Unexpected extra command "${a}"`;
        else if (o.command !== "help" && o.command !== "version") o.command = flag;
        sawCommand = true;
        break;
      default:
        o.error ??= a.startsWith("-") ? `Unknown flag "${a}"` : `Unknown command "${a}"`;
    }
  }
  return o;
}

export const HELP = `aiusagemcp: an MCP server, web dashboard and terminal summary of your AI coding agent usage and cost
(powered by ccusage), with limits that warn you with a system notification

Usage:
  aiusagemcp [mcp] [flags]             Run the MCP server on stdio (what an MCP client starts)
  aiusagemcp dashboard [flags]         Start the dashboard on http://127.0.0.1:4848 and open it
  aiusagemcp summary [flags]           Print a summary in the terminal
  aiusagemcp test-notification         Show a test system notification
  aiusagemcp hook install --agent <a>  Tell you (and the agent) in your AI agent when a limit is over
  aiusagemcp hook install --all        ... for every supported agent whose config folder exists
  aiusagemcp hook uninstall --agent <a> | --all   Remove that hook again
  aiusagemcp hook --agent <a>          What the agent runs as the hook; not for typing yourself

Flags:
  --port <n>          Dashboard port (default 4848; the next ports are tried when busy)
  --no-open           Do not open the browser
  --host <address>    Address to listen on (default 127.0.0.1; use 0.0.0.0 inside Docker).
                      The page still only answers to localhost and 127.0.0.1.
  --offline           Use ccusage's cached pricing instead of fetching it
  --since YYYY-MM-DD  Only read usage from this day on
  --agent <name>      (hook) claude (default), codex, gemini or vscode: Claude Code, Codex CLI, Gemini CLI,
                      VS Code Copilot agent. Writes ~/.claude/settings.json, ~/.codex/hooks.json,
                      ~/.gemini/settings.json or ~/.copilot/hooks/aiusagemcp.json (CLAUDE_CONFIG_DIR,
                      CODEX_HOME and COPILOT_HOME move the first, second and last)
  --all               (hook install/uninstall) Every supported agent whose config folder exists
  --project           (hook install/uninstall, claude) Use ./.claude/settings.json instead of ~/.claude/settings.json
  --json              (summary) Print the normalised data as JSON
  --demo              Show made-up sample data (for screenshots and trying it out)
  -h, --help          Show this help
  -v, --version       Show the version

Limits, notification settings, the check interval (minutes) and the "tell me in my AI agent" hook switch are kept in
settings.json in your config folder (set AIUSAGEMCP_CONFIG_DIR to use another folder).
`;
