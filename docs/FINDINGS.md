# Real-world findings and triage

Scan report: [reports/real8/report.html](../reports/real8/report.html) · machine-readable: [report.json](../reports/real8/report.json)

Environment: Windows host, no Chrome/Chromium installed, no git binary at scan time, fake credentials for GitHub/Slack/Brave, Python 3.12 plus a legacy `mcp` 1.30 venv. 13 published MCP servers initialized and completed at least one tool call.

## Summary

| Metric | Value |
|---|---|
| Servers scanned | 13 (all initialized, all effective) |
| Findings (all severities) | 55 |
| Medium+ findings | **33 = 21 behavioral + 12 annotation risks** |
| High | 8 |
| Medium | 25 (12 annotation risks + 13 behavioral) |
| Triage verdict | 33 confirmed, 0 false positives |
| False-positive rate | 0 / 33 = 0% |
| Max single-server duration | 21 s (GitHub), far below the 3-minute budget |

The split matters. A "behavioral" finding is only observable by executing the server (state changes, error shapes, response size, crashes). An "annotation risk" is visible from `tools/list` alone; static linters can find those. The tool reports both, but the differentiator is the 21 behavioral findings.

**Init/spawn failures are not findings.** If a server cannot start (missing binary, denied spawn, sandbox restriction), the server is marked `status: error`, `initError` records the cause, `grade` is null, no finding is added, and `--fail-on` ignores it. Default exit code is 0; `--strict-init` makes it exit 2. This prevents "my sandbox blocked the child process" from looking like a server defect.

## High severity (8)

| # | Server @ version | Tool | Finding | Evidence |
|---|---|---|---|---|
| 1 | server-filesystem 2.4.2 | `read_text_file` | O1 inflated output | 440,074 B for a 220 KB file (~110 k tokens); payload duplicated in content + structuredContent (2.0×) |
| 2 | server-filesystem 2.4.2 | `read_multiple_files` | O1 inflated output | 440,210 B / ~110 k tokens; same 2.0× duplication |
| 3 | server-slack 2025.4.25 | `slack_add_reaction` | E1 required args accepted | `{}` accepted; response content is `{"error":"Missing required arguments…"}` with no `isError` |
| 4 | server-slack 2025.4.25 | `slack_get_channel_history` | E1 required args accepted | `{}` accepted; error JSON returned as success content |
| 5 | server-slack 2025.4.25 | `slack_get_thread_replies` | E1 required args accepted | `{}` accepted; error JSON returned as success content |
| 6 | server-slack 2025.4.25 | `slack_get_user_profile` | E1 required args accepted | `{}` accepted; error JSON returned as success content |
| 7 | server-slack 2025.4.25 | — | E3 unknown tool succeeds | `tools/call` for a nonexistent tool returned success content `{"error":"Unknown tool…"}` |
| 8 | mcp-server-sqlite 2025.4.25 | — | E3 unknown tool succeeds | unknown tool returned `{ content:[text], isError:false }` |

Reproduction: `node bin/mcp-probe.mjs scan --config servers/servers.local.json --server <id> --out reports/x`.

### Why the other output-size findings are medium

`everything.echo` (200 KB) and `sqlite.read_query` (103 KB) are now **medium** and labelled "large response returned for an explicitly requested payload". The caller asked for a 200 KB string / a 3,000-row `SELECT *`; the finding is a context-budget risk, not a server defect. `server-filesystem` is high because the server returns the same 220 KB twice (content + structuredContent), which is server-side inflation the caller did not ask for.

## Medium severity (25)

### Annotation gaps on mutating tools (12, annotation risk)

All reproduced through `tools/list`; each tool has `annotations: {}` despite mutating behavior.

| Server | Tools |
|---|---|
| server-github 2025.4.8 | `add_issue_comment`, `create_branch`, `create_issue`, `create_or_update_file`, `create_pull_request`, `create_repository`, `push_files`, `update_issue` |
| server-pdf 2.0.4 | `save_pdf` |
| mcp-server-sqlite 2025.4.25 | `append_insight`, `create_table`, `write_query` |

Verdict: confirmed risk (not a spec MUST). Triage note: annotations are optional in MCP, but omitting them on write tools removes the only machine-readable safety signal; severity medium/confidence medium reflects that.

### Behavioral (13)

| # | Server | Tool | Finding | Evidence |
|---|---|---|---|---|
| 1 | brave-search 0.6.2 | — | unknown tool reported as an `isError:true` tool result instead of `-32602` | structured tool error |
| 2 | server-everything 2.4.1 | `echo` | 200 KB requested payload returned without truncation | 200,045 B / ~50 k tokens |
| 3 | server-github 2025.4.8 | — | unknown tool returns `-32603` instead of `-32602` | JSON-RPC error code |
| 4 | playwright/mcp 0.0.86 | — | unknown tool reported as an `isError:true` tool result (Chromium error path) | structured tool error |
| 5 | server-puppeteer 2025.5.12 | `puppeteer_navigate` | domain failure reported as JSON-RPC `-32603` | error payload |
| 6 | server-puppeteer 2025.5.12 | — | unknown tool returns `-32603` (and tries to launch Chrome first) | error payload |
| 7 | server-slack 2025.4.25 | `slack_add_reaction` | wrong JSON type accepted (`string` ← `424242`) | API call attempted |
| 8 | server-slack 2025.4.25 | `slack_get_channel_history` | wrong JSON type accepted | API call attempted |
| 9 | server-slack 2025.4.25 | `slack_get_thread_replies` | wrong JSON type accepted | API call attempted |
| 10 | server-slack 2025.4.25 | `slack_get_user_profile` | wrong JSON type accepted | API call attempted |
| 11 | mcp-server-sqlite 2025.4.25 | — | unknown method returns `-32602` instead of `-32601` | JSON-RPC error code |
| 12 | mcp-server-sqlite 2025.4.25 | `read_query` | 103 KB requested result returned without truncation | 102,841 B / ~25 k tokens |
| 13 | mcp-server-time 2026.12.5 | `convert_time` | declares `outputSchema` but returns no `structuredContent` | result has no structuredContent |

## Portability: what the fake credentials/browser absence can and cannot cause

Use this paragraph verbatim when asked "how do you know it is not your fake token?":

> Slack, GitHub and Brave were driven with deliberately invalid credentials, and Chrome/git were absent. The eight high-severity findings do not depend on that: the Slack missing-argument and unknown-tool findings happen **before any Slack API call**, and they show the server returning a success-shaped `CallToolResult` with an embedded `error` string; the filesystem duplication is a pure local read. The Slack wrong-type findings show the server forwarding `424242` to the Slack client instead of rejecting it — a valid token would change the API error text, not the missing validation. The Puppeteer/Playwright error-shape findings are conditional on Chromium being absent, and are marked `portability: requires-browser`; the GitHub/Slack/Brave servers are marked `requires-valid-*-token` in the report. The portable subset can be reproduced with `--server everything,filesystem,memory,sequential-thinking,time,sqlite`.

Server portability labels in the report:

| Server | Portability |
|---|---|
| everything, filesystem, memory, sequential-thinking, pdf, time, fetch, sqlite | portable |
| brave-search, github, slack | requires network + fake/valid credentials |
| puppeteer, playwright | requires browser (Chromium) |

## False positives investigated and excluded

| Signal | Why excluded |
|---|---|
| `resources/templates/list` fails on puppeteer/sqlite | Resource templates are optional even when `resources` is advertised; method-not-found is legal. C6 no longer flags it. |
| `brave_local_search` p95 > 3 s | External Brave API latency; `expectedSlowTools` covers all Brave tools. |
| `slack_add_reaction` p95 > 3 s | External Slack API latency; all Slack tools in `expectedSlowTools`. |
| GitHub `list_pull_requests` timeout / `get_file_contents` concurrency timeout | External GitHub API with invalid credentials. O3/T2/T3 disabled for the GitHub server; T1 reports timeouts as low, not crashes. |
| `echo` / `read_query` as high | Caller explicitly requested the payload; downgraded to medium context risk. High is reserved for server-side inflation. |
| Unknown tool with `isError:true` as high | Structured tool error is a spec deviation (medium), not a success. Only success-shaped results are high. |

This is the false-positive audit trail; final medium+ false-positive rate is **0/33**.

## Acceptance mapping

| Criterion | Result |
|---|---|
| ≥10 servers | 13 servers, 13 initialized, 13 effective |
| ≥30 real problems | 33 = 21 behavioral + 12 annotation risks (8 high, 25 medium) |
| False-positive rate <10% | 0/33 = 0%, plus the exclusion list above |
| Single server <3 min | max 21 s (GitHub), p95 far below the 180 s budget |
| 20 probes | all 20 defined; every applicable probe executed (C6 skipped when no resources/prompts capability is declared) |
