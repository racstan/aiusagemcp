# aiusagemcp

An MCP server, local web dashboard and terminal summary of what your AI coding agents cost (Claude Code, Codex, Gemini CLI and more), built on [ccusage](https://github.com/ryoppippi/ccusage). Set limits on daily, weekly or monthly cost or tokens, and get a system notification when you cross one.

This is the Python package of [aiusagemcp](https://github.com/racstan/aiusagemcp): the same program as on npm, under the same name, run with a bundled Node.js, so you do not need Node installed.

Add it to your MCP client as a stdio server:

```json
{ "mcpServers": { "aiusagemcp": { "command": "uvx", "args": ["aiusagewebmcp", "mcp"] } } }
```

Or use the dashboard and the terminal summary:

```sh
uvx aiusagewebmcp dashboard
uvx aiusagewebmcp summary
```

Try it with made-up sample data: `uvx aiusagewebmcp dashboard --demo`.

It runs on your computer and uploads nothing. See the [full README](https://github.com/racstan/aiusagemcp#readme) for the tools, options, privacy and screenshots.

Licensed under PolyForm Noncommercial 1.0.0.

<!-- mcp-name: io.github.racstan/aiusagemcp -->
