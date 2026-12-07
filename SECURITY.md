# Security

## Reporting a security problem

Please report security problems privately, so they can be fixed before anyone else learns about them:

1. Open the [**Security** tab](https://github.com/racstan/aiusagemcp/security) of this repository.
2. Choose **Report a vulnerability** and describe what you found, with the steps to reproduce it if you can.

Only the maintainer sees the report. You'll get a reply there, usually within a few days.

Please don't report security problems in public issues. Everything else (bugs, setup trouble, ideas) is welcome in [GitHub issues](https://github.com/racstan/aiusagemcp/issues).

## Supported versions

Fixes go into the latest release. Update with `npm install -g aiusagewebmcp@latest`, or use `npx aiusagewebmcp@latest`.

## What aiusagemcp does with your data

aiusagemcp runs on your own computer. It uploads nothing and has no telemetry of its own.

- **Where the data comes from.** It runs [ccusage](https://github.com/ccusage/ccusage), a pinned dependency, which reads the usage logs your coding agents already keep on this computer (for Claude Code, `~/.claude/projects/`). aiusagemcp keeps the results in memory only and writes no files.
- **Network calls made by ccusage.** ccusage fetches current model prices from the internet unless you pass `--offline`, and it has its own anonymous usage telemetry, which you can turn off with `npx ccusage telemetry disable`.
- **The dashboard is local only.** It listens on `127.0.0.1` (the Docker image listens on every address inside its container, so publish the port on `127.0.0.1`) and rejects requests with any other `Host` header, so it can't be reached from other computers or through DNS rebinding. The one action that changes anything, a refresh, only works from a localhost page.
- **Settings stay in your browser.** Theme, animations and other choices are kept in the browser's local storage.
- **`--demo`** shows made-up sample data and doesn't read your logs at all.

Your usage data includes project folder names, model names and costs. Screenshots of your own dashboard show them, so check before sharing one.
