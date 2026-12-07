<!-- The Docker Hub page for rachitasthana/aiusagemcp. .github/workflows/dockerhub-description.yml copies it to Docker Hub when it changes. -->
# aiusagemcp

An MCP server and colourful local web dashboard of what your AI coding agents cost you: Claude Code, Codex, Gemini CLI, Antigravity and about twenty others. Usage is read from the logs your agents already keep, through [ccusage](https://github.com/ccusage/ccusage).

**Free for personal use.** Using it in a business, or selling, hosting or building a product on it, needs a license from the author: [ask for one](https://github.com/racstan/aiusagemcp/issues/new?template=commercial_license.yml). Source, issues and the full README are on [GitHub](https://github.com/racstan/aiusagemcp).

![A tour of the dashboard: cost over time, detailed usage, sessions and the dark theme](https://raw.githubusercontent.com/racstan/aiusagemcp/main/docs/media/tour.gif)

*The pictures show made-up sample data, not real usage.*

## Run it

```sh
docker run --rm -p 127.0.0.1:4848:4848 \
  -v "$HOME/.claude:/home/node/.claude:ro" \
  -v "$HOME/.codex:/home/node/.codex:ro" \
  rachitasthana/aiusagemcp
```

Then open http://localhost:4848.

On Windows PowerShell, use `$env:USERPROFILE` in place of `$HOME`, and a backtick (`` ` ``) in place of `\` at the line ends.

## Mount your agents' usage folders

Mount the folder of each agent you use, read-only (`:ro`), under `/home/node`:

| Agent | Folder in your home |
| --- | --- |
| Claude Code | `.claude` |
| Codex | `.codex` |
| Gemini CLI | `.gemini` |
| Qwen Code | `.qwen` |
| GitHub Copilot CLI | `.copilot` |
| Amp | `.local/share/amp` |

## Other ways to run it

Anything after the image name replaces the default arguments (`dashboard --host 0.0.0.0 --no-open`), so keep them for the dashboard.

- **Sample data,** no folders needed:
  `docker run --rm -p 127.0.0.1:4848:4848 rachitasthana/aiusagemcp dashboard --host 0.0.0.0 --no-open --demo`
- **Terminal summary:**
  `docker run --rm -v "$HOME/.claude:/home/node/.claude:ro" rachitasthana/aiusagemcp summary`
- **MCP server (stdio):**
  `docker run -i --rm -v "$HOME/.claude:/home/node/.claude:ro" rachitasthana/aiusagemcp mcp` (limits work, but a container cannot show system notifications)
- **Without Docker:** `npx aiusagewebmcp` (MCP server) or `npx aiusagewebmcp dashboard`

## Tags

- `latest`: the newest release
- `0.1.0` and so on: one tag per release

Every tag is built for `linux/amd64` and `linux/arm64`.

## Privacy

- **Only on your computer.** The container listens on every address inside itself, but the dashboard only answers to `localhost` and `127.0.0.1`. Publish the port on `127.0.0.1` as shown above.
- **Nothing is uploaded** by aiusagemcp.
- **ccusage** fetches current model prices from the internet and has its own anonymous telemetry. Turn the telemetry off with `-e CCUSAGE_TELEMETRY_DISABLED=1`.

## License

[PolyForm Noncommercial 1.0.0](https://github.com/racstan/aiusagemcp/blob/main/LICENSE.md). ccusage stays under its own MIT license.
