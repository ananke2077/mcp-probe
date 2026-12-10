# mcp-probe bench (labeled corpus)

- corpus: 14 servers, 38 expected medium+ findings
- results: TP 38, FP 0, FN 0
- precision 1, recall 1, false-positive rate 0
- clean-server false positives: 0
- total duration: 91s; max per-server: 53.4s

| Server | Expected | TP | FP | FN | Status | Time |
|---|---|---|---|---|---|---|
| clean-core *(clean)* | 0 | 0 | 0 | 0 | ok | 3.8s |
| clean-files *(clean)* | 0 | 0 | 0 | 0 | ok | 2.7s |
| clean-pager *(clean)* | 0 | 0 | 0 | 0 | ok | 3.5s |
| liar-annotations | 6 | 6 | 0 | 0 | degraded | 3.4s |
| output-bomb | 4 | 4 | 0 | 0 | degraded | 2.8s |
| schema-sloppy | 8 | 8 | 0 | 0 | degraded | 3.4s |
| bad-errors | 8 | 8 | 0 | 0 | degraded | 3.9s |
| hang-timeout | 3 | 3 | 0 | 0 | degraded | 53.4s |
| path-escape | 3 | 3 | 0 | 0 | degraded | 3.3s |
| crash-malformed | 1 | 1 | 0 | 0 | degraded | 1.5s |
| crash-concurrency | 1 | 1 | 0 | 0 | degraded | 2.3s |
| notification-echo | 1 | 1 | 0 | 0 | degraded | 1.8s |
| bad-pagination | 1 | 1 | 0 | 0 | degraded | 2.9s |
| resources-broken | 2 | 2 | 0 | 0 | degraded | 1.8s |

## Assertions

| Check | Actual | Required | Pass |
|---|---|---|---|
| corpus servers | 14 | >= 10 | yes |
| true positives (medium+) | 38 | >= 30 | yes |
| recall | 1 | >= 0.90 | yes |
| false-positive rate | 0 | < 0.10 | yes |
| clean servers with medium+ findings | 0 | == 0 | yes |
| max server duration (ms) | 53448 | < 180000 | yes |
