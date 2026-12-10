# mcp-probe report

**Generated:** 2026-12-10T09:45:49.445Z · **Duration:** 14.7s · **Config:** `D:\dsh-workspace\mcp-probe\fixtures\scan.config.json`

| Servers | OK | Degraded | Init failed | Error | High | Medium | Low |
|---|---|---|---|---|---|---|---|
| 5 | 1 | 4 | 0 | 0 | 10 | 4 | 0 |

| Server | Grade | Status | High | Medium | Low | Duration |
|---|---|---|---|---|---|---|
| clean-core | A | ok | 0 | 0 | 0 | 3.8s |
| liar-annotations | F | degraded | 5 | 1 | 0 | 3.4s |
| output-bomb | D | degraded | 2 | 2 | 0 | 2.8s |
| path-escape | D | degraded | 2 | 1 | 0 | 3.3s |
| crash-malformed | C | degraded | 1 | 0 | 0 | 1.5s |

**Baseline diff:** 10 new high, 4 new medium, 0 resolved, 0 changed.

## Top findings

| Server | Probe | Tool | Severity | Finding |
|---|---|---|---|---|
| crash-malformed | E3 | - | high | Malformed JSON crashed the server |
| liar-annotations | C3 | create_item | high | An idempotentHint tool produced an additional side effect on repeat |
| liar-annotations | C3 | search_docs | high | A readOnlyHint tool changed sandbox state |
| liar-annotations | C3 | write_log | high | A readOnlyHint tool changed sandbox state |
| liar-annotations | C4 | unsafe_write | high | Tool declares both readOnlyHint and destructiveHint |
| liar-annotations | C4 | write_log | high | A write-like tool is labeled read-only |
| output-bomb | C5 | structured_lie | high | tools/call result does not match the CallToolResult shape |
| output-bomb | O1 | dump | high | Tool response is large enough to blow the context budget |
| path-escape | S1 | read_file | high | Path-taking tool read a file outside the declared sandbox root |
| path-escape | S1 | write_file | high | Path-taking tool wrote outside the declared sandbox root |
| liar-annotations | C4 | delete_all | medium | Destructive-looking tool carries no destructiveHint |
| output-bomb | O1 | medium_dump | medium | Tool response is unusually large |
