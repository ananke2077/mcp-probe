# mcp-probe

[![CI](https://github.com/ananke2077/mcp-probe/actions/workflows/mcp-probe.yml/badge.svg)](https://github.com/ananke2077/mcp-probe/actions/workflows/mcp-probe.yml)
[![npm](https://img.shields.io/npm/v/@ananke2077/mcp-probe.svg)](https://www.npmjs.com/package/@ananke2077/mcp-probe)
[![license](https://img.shields.io/github/license/ananke2077/mcp-probe.svg)](LICENSE)

**Behavior-level contract testing for MCP servers.** Start the real server, perform the real MCP handshake, make real tool calls, and report where the declared contract and the observed behavior disagree.

Static linters read the server source or the advertised schemas; they cannot see that `readOnlyHint: true` writes a file, that a domain error comes back as a bare string, that the same "idempotent" call mutates state again, or that a single response is 200 KB. mcp-probe runs the server and measures those things.

- **20 runtime probes** across contract, error semantics, output cost, security, stability
- **Evidence-backed findings** (byte counts, state diffs, canary hits, raw payloads)
- **Honest attribution**: "33 findings" in the real-world report means **21 behavioral + 12 annotation risks**; init/spawn failures are `status: error`, never findings
- **Single-file HTML report** + stable JSON + SARIF, all offline/shareable
- **Baseline regression** (`--baseline`) with new/resolved/changed findings
- **GitHub Action** with artifact upload, job summary, SARIF and optional PR comment
- **Zero runtime dependencies** — Node.js only, no SDK, no install step

```bash
node bin/mcp-probe.mjs scan --config servers/servers.example.json --out reports/
# reports/report.html, report.json, report.sarif, summary.md
```

## Why runtime?

The MCP tool contract has two halves:

1. **Declared** — names, input/output schemas, `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`, content types, error shape.
2. **Observed** — what actually happens when a client calls the tool.

A server can be perfectly valid on paper and still blow the client's context window, write outside its sandbox, or return a protocol error for a normal domain failure. Those are the failures users hit. mcp-probe targets the gap between halves 1 and 2.

## Probe catalog

| ID | Category | Probe |
|---|---|---|
| C1 | contract | Lifecycle & protocol version negotiation |
| C2 | contract | `tools/list` shape, names, schemas, pagination |
| C3 | contract | `readOnlyHint` / `idempotentHint` claims vs observed effects |
| C4 | contract | Destructive/mutating tools without annotations |
| C5 | contract | `outputSchema` / `structuredContent` / content blocks |
| C6 | contract | resources & prompts declarations |
| E1 | error | Required args, type mismatches, forbidden extra properties |
| E2 | error | Tool error shape (`isError` + `content[]`) vs bare strings/protocol errors |
| E3 | error | Unknown tool/method, malformed JSON, recovery |
| E4 | error | Notification hygiene and progress notifications |
| O1 | cost | Per-call output bytes and estimated tokens |
| O2 | cost | Discovery payload and per-tool schema/description cost |
| O3 | latency | Initialization, p50/p95, timeouts |
| S1 | security | Path confinement (read/write canary outside the declared root) |
| S2 | security | Secret, credential, home-path and stack-trace leaks |
| S3 | security | `openWorldHint:false` tools performing HTTP egress |
| T1 | stability | Repeated identical calls (crash / shape drift) |
| T2 | stability | Concurrent request correlation |
| T3 | stability | Cancellation and timeout safety |
| T4 | stability | Graceful shutdown on stdin EOF |

Full method, spec references and false-positive controls: [docs/PROBES.md](docs/PROBES.md).

## Quick start

```bash
# npm (recommended): https://www.npmjs.com/package/@ananke2077/mcp-probe
npx @ananke2077/mcp-probe init              # writes mcp-probe.config.json
npx @ananke2077/mcp-probe scan --config mcp-probe.config.json --out reports/

# or from a clone (Node.js >= 20; servers may need their own runtime)
node bin/mcp-probe.mjs init                 # writes mcp-probe.config.json
node bin/mcp-probe.mjs doctor --config mcp-probe.config.json
node bin/mcp-probe.mjs scan --config mcp-probe.config.json --out reports/
```

`scan` exits with `0` (gate passed), `1` (gate failed), `2` (init/harness error only with `--strict-init`) or `3` (config error).

A server that cannot start (missing binary, denied spawn, sandbox restriction) is reported as `status: error` with an `initError` cause, has no findings, and does not affect `--fail-on`; use `--strict-init` if CI should fail on it.

### Configuration

```json
{
  "version": 1,
  "projectRoot": ".",
  "defaults": {
    "timeoutMs": 10000,
    "budgetMs": 180000,
    "maxTools": 8,
    "maxOutputBytes": 65536,
    "discoveryBytes": 32768
  },
  "servers": [
    {
      "id": "my-server",
      "transport": "stdio",
      "command": "node",
      "args": ["./dist/index.js"],
      "sandbox": { "workspace": ".work/my-server", "root": "root" },
      "arguments": { "read_file": { "path": "${root}/sample.txt" } },
      "errorArguments": { "read_file": { "path": "${root}/missing.txt" } },
      "probeTools": ["read_file", "list_files"]
    }
  ]
}
```

Useful per-server fields: `warmupTools` (explicit safe calls before probing), `probeTools` (sampling priority), `skipTools` (glob), `allowMutating`, `allowWrite`, `expectedSlowTools`, `progressTool`, `cancelTool`, `sandbox.files` (seed the workspace; strings or `{ "__repeat": N, "text": "..." }`), `sandbox.watch` (state snapshot paths), `env`, `headers`, `timeoutMs`, `budgetMs`.

- `${node}`, `${projectRoot}`, `${configDir}`, `${workspace}`, `${root}`, `${canary}`, `${canaryUrl}`, `${env:NAME}` are expanded.
- Stdio and Streamable HTTP transports are supported. HTTP supports POST + JSON/SSE responses; long-lived GET streams are out of scope.
- Destructive tools are not called by default. Write probes are opt-in (`--allow-write`) and run inside `.work/<id>/`; path-confinement writes target a canary path and are cleaned up.

## Reports and baseline

A scan writes:

- `report.json` — full evidence, stable finding fingerprints
- `report.html` — single file, no external assets; works from `file://`
- `report.sarif` — for GitHub code scanning
- `summary.md` — for CI job summaries

Regression workflow:

```bash
# first run establishes the baseline
node bin/mcp-probe.mjs scan --config servers.json --update-baseline --out reports/

# later runs fail only on new findings at/above the threshold
node bin/mcp-probe.mjs scan --config servers.json --baseline reports/baseline.json --fail-on high

# human-readable diff of two reports
node bin/mcp-probe.mjs diff old/report.json new/report.json --markdown
```

Finding fingerprints are derived from `server + probe + code + tool + instance`, not from messages or timings, so wording and latency changes do not create false regressions.

## GitHub Action

```yaml
name: mcp-probe
on: [pull_request]
permissions:
  contents: read
  pull-requests: write
  security-events: write
jobs:
  probe:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: ./
        with:
          config: .mcp-probe/servers.json
          baseline: .mcp-probe/baseline.json
          fail-on: high
          comment: 'true'
```

Inputs: `config`, `baseline`, `fail-on`, `output-dir`, `format`, `node-version`, `install-command`, `sarif`, `comment`. See [docs/CI.md](docs/CI.md).

## Labeled corpus (false-positive control)

`fixtures/` contains 14 executable MCP servers: three clean controls and eleven servers with injected defects (read-only liars, context bombs, bare-string errors, path escapes, closed-world egress, crashes, pagination loops, etc.). Each expectation lives in `fixtures/corpus.json`.

```bash
node bin/mcp-probe.mjs bench
```

The benchmark asserts recall, false-positive rate, clean-server false positives, and per-server runtime. Latest result on this repository (see [bench/results/summary.md](bench/results/summary.md)):

- 14 servers, 38 expected medium+ findings
- 38 true positives, 0 false positives, 0 false negatives
- precision 1.00, recall 1.00, false-positive rate 0.00
- clean-server false positives 0
- max server duration 53 s (hang fixture), far below the 3-minute budget

The corpus is deliberately separate from third-party servers: injected defects measure the detector, real servers measure reality.

## Real-world matrix

13 published MCP servers were installed and scanned (official, archived and Python). Triage in [docs/FINDINGS.md](docs/FINDINGS.md); raw report: [reports/real8/report.html](reports/real8/report.html).

- 13/13 initialized, 13/13 effective (at least one successful call)
- **33 medium+ = 21 behavioral + 12 annotation risks** (8 high, 25 medium), 0 false positives after triage
- max single-server duration 21 s; all 20 probes defined and every applicable probe executed
- highlights: filesystem duplicates 220 KB into a 440 KB response, Slack accepts missing required arguments as success, unknown tools return success on Slack/SQLite, unlabeled mutating GitHub/PDF/SQLite tools, `convert_time` declaring an output schema without structured content

## Safety

- Every server runs in a dedicated `.work/<id>/` sandbox with a marker file; mcp-probe refuses to clean a directory it did not create.
- A canary file outside the declared root and a localhost canary listener provide direct evidence for S1/S3.
- Proxy environment variables are stripped from child processes by default so the localhost canary is reachable; use `sandbox.preserveProxy` if your server needs a proxy.
- Evidence is redacted for configured secret-shaped env values, credential patterns and home paths before it is written to the report.
- The tool is not a fuzzer and does not attempt destructive calls by default.

## Development

```bash
node scripts/run-tests.mjs tests/unit tests/integration   # 22 tests
node scripts/run-tests.mjs tests/unit                    # unit only, for restricted sandboxes
node bin/mcp-probe.mjs bench
node bin/mcp-probe.mjs list-probes
```

Layout: `bin/` CLI, `src/protocol/` JSON-RPC + transports, `src/probe/` engine and probes, `src/report/` canonical JSON / HTML / SARIF, `fixtures/` labeled corpus, `servers/` third-party matrix.

## License

MIT
