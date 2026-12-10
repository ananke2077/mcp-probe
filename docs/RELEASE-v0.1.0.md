# v0.1.0 — behavior-level contract testing for MCP servers

First public release. Static linters read a server's source or its advertised schemas; `mcp-probe` starts the real server, performs the real handshake, makes real tool calls, and reports where the declared contract and the observed behavior disagree.

## Highlights

- **20 runtime probes** across contract, error semantics, output cost, security and stability — all of them actually call the server.
- **Evidence-backed findings**: byte counts, state diffs, canary hits, raw payloads, plus a reproduction command per finding.
- **Single-file HTML report** (no external links, opens from `file://`) + stable JSON fingerprint + SARIF + Markdown summary.
- **Baseline regression** (`--baseline` / `--update-baseline` / `diff`) with new / resolved / changed findings.
- **GitHub Action** with artifact upload, job summary, SARIF and optional PR comment.
- **Zero runtime dependencies** — Node.js 20+ only, no MCP SDK, no install step.

## Install

```bash
npx @ananke2077/mcp-probe list-probes
npx @ananke2077/mcp-probe scan --config mcp-probe.config.json --out reports/
```

> The unscoped name `mcp-probe` was rejected by npm as too similar to `mcpprobe`; the package is published as `@ananke2077/mcp-probe`.

## Numbers in this release

| Metric | Value |
|---|---|
| Published MCP servers scanned | 13 (13/13 initialized, 13/13 effective) |
| Medium+ findings | 33 = **21 behavioral** + 12 annotation risks |
| High severity | 8 (reproduced with evidence) |
| False positives after triage | 0 / 33, self-triaged — every finding carries its evidence and repro command |
| Labeled fixture corpus | 14 servers, **38 TP / 0 FP / 0 FN**, clean-server false positives 0 |
| Slowest single server | 21 s (well under the 3-minute budget) |

The behavioral/annotation split matters: only the 21 behavioral findings require executing the server (state changes, error shapes, response size, crashes). The 12 annotation risks are visible from `tools/list` alone and static linters can find those too.

Init or spawn failures are **not** findings: a server that cannot start is reported as `status: error` with an `initError` cause, has no findings, and does not affect `--fail-on` (use `--strict-init` to fail CI on it).

## Known limitations

- Triage is self-assessed. Every finding ships with its evidence and a reproduction command so it can be checked independently.
- The real-world matrix used fake GitHub/Slack/Brave credentials and a machine without Chrome/git, so a handful of error-semantics findings are environment-dependent. Details in `docs/FINDINGS.md`.
- This is a contract/robustness probe, not a security scanner: no CVE lookup, no fuzzing, no load testing.

## Links

- Probe catalog and spec references: `docs/PROBES.md`
- Method and false-positive controls: `docs/METHODOLOGY.md`
- Real-world findings and triage: `docs/FINDINGS.md`
- Example report: `reports/real8/report.html`
- CI setup: `docs/CI.md`

MIT licensed.
