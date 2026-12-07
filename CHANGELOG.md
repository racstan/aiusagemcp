# Changelog

All notable changes to aiusagemcp.

## 0.1.1 · A faster hook

- **The prompt hook starts in under a second** when aiusagewebmcp is installed globally (`npm install -g aiusagewebmcp`): `hook install` then writes `aiusagewebmcp hook --agent <name>`. Through npx, which checks npm on every prompt, each prompt waited 3 to 5 seconds; `hook install` still falls back to npx without a global install, and says so.
- Running `hook install` again replaces an older form of the entry (such as the npx one) instead of adding a second.
- The dashboard's Warnings panel gives the global install and then the install command.

## 0.1.0 · First release

The npm and PyPI package is **aiusagewebmcp** (npm refuses aiusagemcp as too close to another package); the commands are `aiusagemcp` and `aiusagewebmcp`.

Started as a copy of [aiusagewebdashboard](https://github.com/racstan/aiusagedashboard) 0.1.0, turned into an MCP server.

- **MCP server (stdio):** `npx aiusagewebmcp` (or `aiusagemcp mcp`) runs it. Tools: `get_usage_summary`, `get_usage` (a named period or a from/to range, by agent, model and day), `list_limits`, `set_limit`, `remove_limit`, `set_notifications` (notifications, the agent hook and the check interval) and `send_test_notification`.
- **Limits with system notifications:** daily, weekly or monthly limits on cost (USD) or tokens. Crossing one shows a native notification (Windows toast, macOS Notification Center, Linux notify-send) once per limit per period. Set them in the dashboard's Settings page (**Warnings**) or through the MCP tools; both use `settings.json` in your config folder (`AIUSAGEMCP_CONFIG_DIR` overrides it). `aiusagemcp test-notification` shows a test one.
- **Check interval is a setting:** usage is refreshed and the limits checked every 5 minutes by default; set 1 to 1440 minutes in the Warnings panel, with `set_notifications` or as `checkIntervalMinutes` in `settings.json`. It applies without a restart.
- **Prompt hook for AI agents:** `aiusagemcp hook --agent claude|codex|gemini|vscode` prints each agent's documented JSON (Claude Code and Codex `UserPromptSubmit`, Gemini CLI `BeforeAgent`, VS Code `UserPromptSubmit`) so you, and where supported the model, are told when a limit is over, once per limit per period and per agent (separate from the system notification). `aiusagemcp hook install|uninstall --agent <name>` (or `--all` for every agent whose config folder exists; `--project` for Claude Code) merges into `~/.claude/settings.json`, `$CODEX_HOME/hooks.json`, `~/.gemini/settings.json` or `~/.copilot/hooks/aiusagemcp.json` without touching other hooks, keeps a `.bak` and refuses invalid JSON. It never blocks a prompt (always exits 0, about 4 seconds at most) and reads a small `usage-cache.json` that the MCP server and dashboard keep up to date. A **Tell me in my AI agent** switch in the Warnings panel (`agentHook` in the settings; the old `claudeCodeHook` is still read) turns it off, the panel shows a row per agent, and `list_limits` shows which agents have it. Cursor, Windsurf and opencode are not supported (see the README).
- **Registry:** `mcpName` `io.github.racstan/aiusagemcp` and a `server.json` for the official MCP Registry.

Everything from the dashboard it started from:

- **A local web dashboard of what your AI coding agents cost.** `npx aiusagewebmcp dashboard` starts it on `127.0.0.1:4848` (the next free port if that one is busy) and opens your browser. It covers every agent ccusage detects: Claude Code, Codex, Gemini CLI, OpenCode, Antigravity and others.
- **Pages:**
  - **Overview:** cost, tokens, sessions and cache-read share, each compared with the previous period; cost over time by day, week or month, stacked by agent or model; top models and projects.
  - **Detailed usage:** cost and tokens hour by hour for 1 day (from 00:00 yesterday, the default), Today, 5 hours, 12 hours, This week, This month or a custom span, with the cost of the period at the foot of the table.
  - **Sessions:** every session, sortable on every column, with a minimum-cost filter, paging, CSV export and the period's total.
  - **Agents, Models and Projects:** share of cost and a sortable breakdown table.
  - **Settings:** theme, animations (off by default), the optional Claude 5-hour limit window card, and the Warnings (limits).
- **Filters on every page** for date range, agents, models and text. They live in the address, so links keep them.
- **Terminal summary:** `aiusagemcp summary` prints cost and tokens for today, this week, this month and all time, by agent and top models. `--json` prints the data.
- **Docker image:** `rachitasthana/aiusagemcp` on Docker Hub; mount your agents' usage folders read-only.
- **Flags:** `--port`, `--no-open`, `--host` (for Docker), `--offline` (ccusage's cached prices), `--since YYYY-MM-DD`, `--demo` (made-up sample data).
- **Looks:** a vibrant light theme and a near-black dark theme, both in violet, pink, orange and teal.
- **Local and private:** listens on `127.0.0.1` only, rejects other host names, writes only its settings file and has no telemetry of its own.
- **License:** PolyForm Noncommercial 1.0.0, free for personal and other noncommercial use; use in or for a business needs a commercial license from the author.
