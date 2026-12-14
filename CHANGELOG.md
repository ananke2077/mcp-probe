# Changelog

## 0.1.2

- Supersedes the staged 0.1.1. Includes `scripts/`, `bench/results/` and `tests/` in the npm tarball so `npm test`, `npm run test:unit` and `npm run bench` work from an installed package.
- Fix the `bench` npm script to call `node bin/mcp-probe.mjs bench`.
- No runtime behavior or probe changes.

## 0.1.1

- Published briefly; superseded by 0.1.2 and deprecated on npm (the first tarball still pointed `bench` at a missing file and included `bench/.tmp`).

## 0.1.0

- 20 runtime probes across contract, error semantics, output cost, security and stability.
- Zero-dependency MCP client: stdio and Streamable HTTP transports, version negotiation, server-to-client request handlers (ping/roots/sampling/elicitation), pagination, cancellation and shutdown.
- Evidence-backed findings with JSON fingerprints, single-file HTML report, SARIF, Markdown summary.
- Baseline regression (`--baseline`, `--update-baseline`, `diff`) and CI gate exit codes.
- Labeled corpus of 14 executable fixtures with benchmark assertions for recall, false-positive rate, clean-server false positives and per-server runtime.
- GitHub composite action and workflow.
- Real-world scan matrix of 13 published MCP servers; triage in `docs/FINDINGS.md`.
- Published to npm as `@ananke2077/mcp-probe` (the unscoped name `mcp-probe` was rejected by npm as too similar to `mcpprobe`).
