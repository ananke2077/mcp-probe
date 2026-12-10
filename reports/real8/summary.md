# mcp-probe report

**Generated:** 2026-12-10T10:12:35.433Z · **Duration:** 1.4m · **Config:** `D:\dsh-workspace\mcp-probe\servers\servers.local.json`

**Medium+ split:** 21 behavioral + 12 annotation risks (out of 33 medium+).

| Servers | OK | Degraded | Init failed | Error | High | Medium | Low |
|---|---|---|---|---|---|---|---|
| 13 | 3 | 10 | 0 | 0 | 8 | 25 | 22 |

| Server | Grade | Status | High | Medium | Low | Duration |
|---|---|---|---|---|---|---|
| everything | B | degraded | 0 | 1 | 2 | 13.4s |
| filesystem | D | degraded | 2 | 0 | 1 | 4.2s |
| memory | A | ok | 0 | 0 | 1 | 3.4s |
| sequential-thinking | A | ok | 0 | 0 | 1 | 1.7s |
| brave-search | B | degraded | 0 | 1 | 2 | 4.4s |
| puppeteer | B | degraded | 0 | 2 | 3 | 2.9s |
| playwright | B | degraded | 0 | 1 | 4 | 5.0s |
| pdf | B | degraded | 0 | 1 | 2 | 1.8s |
| time | B | degraded | 0 | 1 | 1 | 3.2s |
| fetch | A | ok | 0 | 0 | 1 | 3.9s |
| github | D | degraded | 0 | 9 | 1 | 20.8s |
| slack | F | degraded | 5 | 4 | 2 | 16.2s |
| sqlite | C | degraded | 1 | 5 | 1 | 3.0s |

## Top findings

| Server | Probe | Tool | Severity | Finding |
|---|---|---|---|---|
| filesystem | O1 | read_multiple_files | high | Tool response is inflated by duplicated payload |
| filesystem | O1 | read_text_file | high | Tool response is inflated by duplicated payload |
| slack | E1 | slack_add_reaction | high | Tool accepted a call with missing required arguments |
| slack | E1 | slack_get_channel_history | high | Tool accepted a call with missing required arguments |
| slack | E1 | slack_get_thread_replies | high | Tool accepted a call with missing required arguments |
| slack | E1 | slack_get_user_profile | high | Tool accepted a call with missing required arguments |
| slack | E3 | - | high | Calling an unknown tool returned success |
| sqlite | E3 | - | high | Calling an unknown tool returned success |
| brave-search | E3 | - | medium | Unknown tool is reported as a tool error instead of a protocol error |
| everything | O1 | echo | medium | Large response returned for an explicitly requested payload |
| github | C4 | add_issue_comment | medium | Mutating tool carries no annotations at all |
| github | C4 | create_branch | medium | Mutating tool carries no annotations at all |
