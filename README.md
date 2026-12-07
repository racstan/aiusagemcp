<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/racstan/aiusagemcp/main/docs/logo-dark.svg">
    <img src="https://raw.githubusercontent.com/racstan/aiusagemcp/main/docs/logo.svg" alt="aiusagemcp logo: a terminal window beside a rising cost chart" width="160">
  </picture>
</p>

# aiusagemcp

An MCP server, a colourful web dashboard and a terminal summary of what your AI coding agents cost you: Claude Code, Codex, Gemini CLI, Antigravity and about twenty others. Set limits on what you spend or use per day, week or month, and get a system notification when you cross one.

**Free for personal use.** Using it in a business, or selling, hosting or building a product on it, needs a license from the author, which may come with a fee that we agree on together: [ask for one](https://github.com/racstan/aiusagemcp/issues/new?template=commercial_license.yml).

![A tour of the dashboard: cost over time, detailed usage, sessions and the dark theme](https://raw.githubusercontent.com/racstan/aiusagemcp/main/docs/media/tour.gif)

*All screenshots here show made-up sample data (`--demo`), not real usage.*

## Quick start

### As an MCP server

Add it to your MCP client (Claude Code, Claude Desktop, Cursor, VS Code and others) as a stdio server:

```json
{
  "mcpServers": {
    "aiusagemcp": { "command": "npx", "args": ["-y", "aiusagemcp"] }
  }
}
```

In Claude Code: `claude mcp add aiusagemcp -- npx -y aiusagemcp`. Then ask your agent things like "what have I spent this week?" or "warn me when I pass $50 a day".

| Tool | What it does |
| --- | --- |
| `get_usage_summary` | Cost and tokens for today, this week, this month, the last 30 days and all time, per agent and top models |
| `get_usage` | Cost and tokens for one period (`today`, `yesterday`, `this_week`, `this_month`, `last_7_days`, `last_30_days`, `all`) or a `from`/`to` range, by agent, model and day |
| `list_limits` | Your limits, how much of each is used this period, and whether notifications are on |
| `set_limit` | Add or change a limit: `period` (day, week, month), `metric` (cost in USD, or tokens) and `amount` |
| `remove_limit` | Remove a limit |
| `set_notifications` | Turn the system notifications and the Claude Code hook message on or off, and set how often usage is checked |
| `send_test_notification` | Show a test notification, to check they reach you |

### The dashboard

```sh
npx aiusagemcp dashboard
```

Starts the dashboard on http://127.0.0.1:4848 (the next port is tried when it is busy) and opens your browser. The first load takes a few seconds while your usage logs are read. Limits are on its Settings page, under **Warnings**.

```sh
npx aiusagemcp summary
```

Prints coloured tables in the terminal. Add `--json` for the raw data; `NO_COLOR` is respected.

Install it once with `npm install -g aiusagemcp`, then run `aiusagemcp dashboard` and `aiusagemcp summary` from any folder. With no command, `aiusagemcp` runs the MCP server.

## Limits and notifications

A limit is an amount of cost (US dollars) or tokens per day, week (Monday to Sunday) or month, counted over all your agents. When usage reaches it, your computer shows a notification: a toast on Windows, Notification Center on macOS, `notify-send` on Linux. Each limit notifies **once per period**: the next one comes in the next day, week or month, or after you change the amount.

Usage is checked when the MCP server or the dashboard starts and then every 5 minutes while one of them runs. You can change that to anything from 1 to 1440 minutes: in the dashboard's **Warnings** panel ("Check usage every N minutes"), with the MCP tool `set_notifications` (`checkIntervalMinutes`), or as `checkIntervalMinutes` in the settings file. A change applies without a restart. Both read the same settings file, so a limit set in one shows in the other:

- Windows: `%APPDATA%\aiusagemcp\settings.json`
- macOS: `~/Library/Application Support/aiusagemcp/settings.json`
- Linux: `$XDG_CONFIG_HOME/aiusagemcp/settings.json` (or `~/.config/aiusagemcp/settings.json`)

Set `AIUSAGEMCP_CONFIG_DIR` to keep it somewhere else. `aiusagemcp test-notification` shows a test notification.

### Tell me in Claude Code

A system notification is easy to miss while you work. The Claude Code hook shows the same warning inside Claude Code: on your next prompt after a limit is crossed, you see a line like

```
aiusagemcp: you have used $59.30 today, over your daily limit of $50.00.
```

and Claude is told too, so it knows. It is once per limit per period, like the notification, and the two are tracked separately (you get both). Add it to your Claude Code user settings (`~/.claude/settings.json`) with:

```sh
npx -y aiusagemcp hook install
```

Use `--project` to add it to `./.claude/settings.json` instead. The command merges into your existing `hooks.UserPromptSubmit` and leaves your other hooks and settings alone, does nothing if it is already there, and keeps the old file as `settings.json.bak`. It writes the command `npx -y aiusagemcp hook`, which works on Windows, macOS and Linux. `aiusagemcp hook uninstall` removes only its own entry. Claude Code reads hooks when a session starts, so open a new session afterwards.

The **Tell me in Claude Code** switch in the Warnings panel (or `claudeCodeHook` in the settings file, or the MCP tool `set_notifications`) turns the message off without uninstalling; the panel also shows whether the hook is installed. The hook never blocks or breaks a prompt: it always exits 0, stays quiet on any error and gives up after about 4 seconds. To stay fast it does not run ccusage on every prompt. The MCP server and the dashboard write the latest limit status to `usage-cache.json` next to the settings file after each check, and the hook reads that. If the file is older than your check interval (nothing is running), the hook refreshes it itself, and uses the old reading or says nothing if that fails.

<p align="center">
  <img src="https://raw.githubusercontent.com/racstan/aiusagemcp/main/docs/media/notification.png" alt="A Windows notification from aiusagemcp: Daily cost limit reached. You have used $59.30 today, over your limit of $50.00." width="476">
</p>

![The Warnings panel: a daily $50 limit over at 119% in red, a monthly $1,000 limit at 66% and a weekly 500M-token limit at 21%](https://raw.githubusercontent.com/racstan/aiusagemcp/main/docs/media/warnings.png)

### With Python

```sh
uvx aiusagemcp dashboard
```

or `pipx install aiusagemcp`. The Python package brings its own Node.js, so you do not need Node installed. As an MCP server: `{ "command": "uvx", "args": ["aiusagemcp", "mcp"] }`.

No usage logs yet, or want to look around first? `npx aiusagemcp dashboard --demo` shows made-up sample data.

### With Docker

```sh
docker run --rm -p 127.0.0.1:4848:4848 \
  -v "$HOME/.claude:/home/node/.claude:ro" \
  -v "$HOME/.codex:/home/node/.codex:ro" \
  rachitasthana/aiusagemcp
```

Then open http://localhost:4848. On Windows PowerShell, use `$env:USERPROFILE` in place of `$HOME`, and `` ` `` in place of `\` at the line ends.

Mount the usage folder of each agent you use, read-only, under `/home/node`. The common ones are:
- Claude Code: `.claude`
- Codex: `.codex`
- Gemini CLI: `.gemini`
- Qwen Code: `.qwen`
- GitHub Copilot CLI: `.copilot`
- Amp: `.local/share/amp`

To turn off ccusage's telemetry in the container, add `-e CCUSAGE_TELEMETRY_DISABLED=1`.

Anything else after the image name replaces the default arguments (`dashboard --host 0.0.0.0 --no-open`):
- `docker run --rm -p 127.0.0.1:4848:4848 rachitasthana/aiusagemcp dashboard --host 0.0.0.0 --no-open --demo` shows sample data;
- `docker run --rm -v "$HOME/.claude:/home/node/.claude:ro" rachitasthana/aiusagemcp summary` prints the terminal summary;
- `docker run -i --rm -v "$HOME/.claude:/home/node/.claude:ro" rachitasthana/aiusagemcp mcp` runs the MCP server (a container cannot show system notifications).

## What you get

- **MCP tools** for usage, cost and limits (above).
- **Overview**: cost, tokens, sessions and cache reads for the period, cost over time by day, week or month (stacked by agent or model), and, if you turn it on in Settings, your Claude 5-hour limit window.
- **Detailed usage**: cost and tokens per hour for 1 day, today, 5 or 12 hours, this week, this month or a custom span, with the cost of the period at the bottom. Hours come from Claude Code only.
- **Sessions**: every session, sortable, with CSV export and the cost of the period in a sticky footer.
- **Agents, Models and Projects**: cost share and a table for each.
- **Warnings** on the Settings page: add, change and remove limits, see how much of each is used, set how often usage is checked, switch the Claude Code hook message on or off, and send a test notification.
- **Filters** on every page by date, agent, model and text; they live in the address, so links keep them.
- **Light and dark themes**, a phone layout, and a terminal summary.

| | |
| --- | --- |
| ![Overview, light theme](https://raw.githubusercontent.com/racstan/aiusagemcp/main/docs/media/overview-light.png) | ![Overview, dark theme](https://raw.githubusercontent.com/racstan/aiusagemcp/main/docs/media/overview-dark.png) |
| ![Detailed usage](https://raw.githubusercontent.com/racstan/aiusagemcp/main/docs/media/detailed.png) | ![Sessions sorted by cost](https://raw.githubusercontent.com/racstan/aiusagemcp/main/docs/media/sessions.png) |
| ![Cost share by model](https://raw.githubusercontent.com/racstan/aiusagemcp/main/docs/media/models.png) | ![Settings](https://raw.githubusercontent.com/racstan/aiusagemcp/main/docs/media/settings.png) |

<p align="center">
  <img src="https://raw.githubusercontent.com/racstan/aiusagemcp/main/docs/media/phone.png" alt="The Overview on a phone" width="260">
  &nbsp;&nbsp;
  <img src="https://raw.githubusercontent.com/racstan/aiusagemcp/main/docs/media/summary.png" alt="aiusagemcp summary in a terminal" width="560">
</p>

## Commands and flags

| Command | What it does |
| --- | --- |
| `aiusagemcp` or `aiusagemcp mcp` | Run the MCP server on stdio |
| `aiusagemcp dashboard` | Start the web dashboard |
| `aiusagemcp summary` | Print a summary in the terminal |
| `aiusagemcp test-notification` | Show a test system notification |
| `aiusagemcp hook install` / `uninstall` | Add or remove the Claude Code hook (`--project` for this folder only) |

| Flag | What it does |
| --- | --- |
| `--port <n>` | Dashboard port (default 4848) |
| `--no-open` | Do not open the browser |
| `--host <address>` | Address to listen on (default 127.0.0.1; `0.0.0.0` inside Docker). The page still only answers to localhost |
| `--offline` | Use cached pricing instead of fetching it |
| `--since YYYY-MM-DD` | Only read usage from this day on |
| `--json` | (summary) Print the data as JSON |
| `--demo` | Show made-up sample data (for screenshots and trying it out) |
| `-h`, `--help` / `-v`, `--version` | Help and version |

## Privacy

aiusagemcp runs on your computer. The MCP server talks only to the client that started it, over stdio. The dashboard listens on 127.0.0.1 only (unless you pass `--host`, as the Docker image does inside its container) and rejects requests for any other host name. It reads the local data ccusage reads from your agents' usage logs, and aiusagemcp itself uploads nothing. Limits are saved in the settings file above, and the usage cache for the Claude Code hook next to it; `aiusagemcp hook install` edits Claude Code's settings.json only when you run it; theme and animations in your browser only.

## Where the data comes from

aiusagemcp reads your local usage logs through [ccusage](https://github.com/ccusage/ccusage), which it runs as a pinned dependency. ccusage stays under its own MIT license; it is not covered by the license below. ccusage has its own anonymous telemetry; turn it off with `npx ccusage telemetry disable`. With `--demo`, ccusage is not run at all. Notifications are shown with [node-notifier](https://github.com/mikaelbr/node-notifier) (MIT).

## Develop

```sh
npm install
npm run typecheck
npm test
npm run build
node dist/cli.js dashboard --no-open
```

`npm run dev:ui` rebuilds the dashboard on change, and `npm run media` regenerates the images in `docs/media` (needs Edge or Chrome, and ffmpeg for the GIF). See [CONTRIBUTING.md](CONTRIBUTING.md).

## Support

If aiusagemcp saves you time, you can sponsor it: [GitHub Sponsors](https://github.com/sponsors/racstan) or [Buy Me a Coffee](https://buymeacoffee.com/rachitasthana).

## License

Copyright (C) 2026 Rachit Asthana

aiusagemcp is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE.md).

- **Free, no need to ask:** personal use with no commercial application (your own projects, study, research, hobbies), and use by charities, schools, public research bodies and government institutions. You may use, change and share it for these.
- **Needs a commercial license from the author:** any other use. That includes using it in or for a company, for paid client work, and selling it, hosting it for others, or building a product or service on it, changed or not. A commercial license may come with a fee, which we work out together when you ask. **[Ask for a commercial license](https://github.com/racstan/aiusagemcp/issues/new?template=commercial_license.yml).**

Without that license, commercial use is not allowed. See [LICENSE.md](LICENSE.md) for the full terms. The dashboard bundles React, which is MIT licensed: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
