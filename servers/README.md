# Third-party server matrix

`servers.local.json` is a local, git-ignored configuration for the published servers used to validate mcp-probe. It is generated/edited by hand because Python virtualenv paths are host-specific.

## npm servers

```bash
# from the repository root, with the bundled pnpm if node/npm are not on PATH
node "C:/Users/<you>/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/pnpm/bin/pnpm.mjs" install
```

The install lives in `servers/node_modules`. Versions are pinned in `servers/package.json`.

| Server | Version |
|---|---|
| @modelcontextprotocol/server-everything | 2.4.1 |
| @modelcontextprotocol/server-filesystem | 2.4.2 |
| @modelcontextprotocol/server-memory | 2.2.3 |
| @modelcontextprotocol/server-sequential-thinking | 2.2.1 |
| @modelcontextprotocol/server-pdf | 2.0.4 |
| @modelcontextprotocol/server-brave-search | 0.6.2 (archived) |
| @modelcontextprotocol/server-puppeteer | 2025.5.12 (archived) |
| @modelcontextprotocol/server-github | 2025.4.8 (archived) |
| @modelcontextprotocol/server-slack | 2025.4.25 (archived) |
| @playwright/mcp | 0.0.86 |

## Python servers

Modern SDK (time, fetch):

```bash
python -m venv servers/.venv
servers/.venv/Scripts/python.exe -m pip install mcp-server-time==2026.12.5 mcp-server-fetch==2026.12.5
```

Legacy SDK (sqlite, mcp-server-sqlite 2025.4.25 is incompatible with `mcp` 2.x):

```bash
python -m venv servers/.venv-legacy
servers/.venv-legacy/Scripts/python.exe -m pip install "mcp<2" "mcp-server-sqlite==2025.4.25"
```

`mcp-server-git` is omitted because it requires a `git` binary, which is not installed on this host.

## Run

```bash
node bin/mcp-probe.mjs doctor --config servers/servers.local.json
node bin/mcp-probe.mjs scan --config servers/servers.local.json --out reports/real --format json,html,sarif --fail-on none
```

The configuration sets fake credentials for GitHub/Slack/Brave and uses `--ignore-robots-txt` plus a localhost canary URL for the fetch server, so the scan does not touch real accounts. Servers that cannot run (browser missing, no git) still initialize and exercise error/metadata probes; their calls report real error shapes.
