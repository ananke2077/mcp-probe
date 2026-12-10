# Methodology, confidence and limitations

## What is measured

mcp-probe is a black-box behavioral test harness. It starts the server as a child process (or connects over Streamable HTTP), performs the MCP lifecycle handshake, lists tools/resources/prompts, calls tools with synthesized or configured arguments, and records:

- raw JSON-RPC responses and errors
- response bytes and an estimated token count
- per-call latency and timeouts
- workspace state snapshots (path, size, mtime, SHA-256 for small files) before/after calls
- server stderr
- notifications and protocol anomalies
- canary file reads/writes outside the declared sandbox root
- HTTP requests that arrive at a localhost canary listener

Findings are grouped by probe and tool; the same probe/code/tool combination is deduplicated.

## Confidence

| Confidence | Meaning | Counted |
|---|---|---|
| high | Direct evidence: state diff, canary hit, wrong response type, crash, exact byte count over threshold | yes |
| medium | Controlled inference: missing annotation on a clearly mutating name, unlabeled tool, single-signal leak | yes, at medium severity |
| low | Heuristic or spec-ambiguous (e.g. cancellation completed anyway, missing `-32700`) | no (advisory only) |

## Severity

- `high` — broken invariant or security boundary: read-only tool wrote, path escape, required arguments accepted, crash, context bomb >64 KiB, missing structured output for a declared schema, secret leak.
- `medium` — declared contract is inaccurate or a concrete risk: missing `outputSchema` structured content, domain error as protocol error, unlabeled mutating tools, discovery bloat, slow calls, no `destructiveHint`, closed-world egress.
- `low` — advisory: missing backwards-compatible JSON text block, extra property accepted, path/stack alone, missing parse error.
- `info` — diagnostics such as version fallback.

Scores are a presentation aid: `100 - 20×high - 8×medium - 2×low`, floored at zero; grades A–F. Gates use raw findings, not scores.

## Sampling

- At most `maxTools` tools per server are sampled (default 8), prioritized by annotations, output schema, path/URL arguments and name heuristics, then by name.
- One safe warm-up call per sampled read-only tool happens before probes, so output-size and latency probes have real data even if no probe selects that tool. `warmupTools` can explicitly include setup tools (for example create table → insert → select in a sqlite sandbox).
- Destructive tools are not called unless the server is explicitly configured `allowMutating`; write probes additionally require `allowWrite`.
- Every server has a wall-clock budget (default 180 s) and every call has a timeout (default 10 s). Repeated timeouts abort the call phase for that server; the report marks coverage and status.
- A server that cannot start or complete the handshake is classified as `status: error` with an `initError` cause (environment, timeout, protocol, unknown). It produces no findings and does not affect `--fail-on`; `--strict-init` makes CI exit 2 instead of 0. Sandbox/exec limitations must never look like server defects.
- Findings carry `kind: behavioral | annotation-risk`. Annotation risks are visible from `tools/list` alone and are reported separately; the headline always shows the split.
- O1 separates requested size from server inflation: a large response to an explicit large request is medium; duplicated or mirrored payload is high.
- Each server carries a `portability` label (`portable`, `requires-browser`, `requires-valid-*-token`) so credential/browser-dependent findings are not presented as universally reproducible.

## Token estimate

`tokens = ceil(ASCII_characters / 4) + non_ASCII_code_points`. This is deliberately conservative for CJK text and is labelled an estimate everywhere. Use it to compare tools and spot context bombs, not to bill exact model usage.

## Labeled corpus

`fixtures/corpus.json` describes 14 executable servers. Three are clean controls; eleven contain injected defects. Expected findings are recorded by `(probe, code, tool)`. The benchmark compares medium+ findings to those labels:

- true positive = reported finding matches a label
- false positive = reported medium+ finding with no label
- false negative = label with no reported finding
- clean-server false positives must be zero

The corpus is intentionally separate from the third-party report: it measures the detector. Real servers measure the world.

## False-positive controls

- Only declared claims are judged (except C4's "no annotations on a mutating tool", capped at medium/confidence medium).
- `isError:true` counts as a valid rejection for invalid input.
- `idempotentHint` compares effects, not response text.
- Tool-level errors do not count as concurrency failures.
- Slow-tool allowlists and expected-slow configuration prevent latency noise.
- Secrets are detected against configured env canaries and credential patterns; detection is done on raw text, while evidence is redacted before storage.
- The benchmark runs in CI; any threshold change that increases false positives fails the bench.

## Limitations

- Not a fuzzer: probes target declared-vs-observed contract gaps, not exhaustive input space.
- HTTP transport covers POST requests with JSON or SSE responses; long-lived GET streams and OAuth flows are not implemented.
- State snapshots are limited to configured `sandbox.watch` paths and bounded by entry/file-size limits; writes outside those paths are invisible to C3 unless the tool exposes them.
- `destructiveHint`/`readOnlyHint` are optional hints in the MCP spec; C4 findings about missing annotations are risk findings, not spec MUST violations.
- The corpus is synthetic by design; real-server triage is manual and documented in `docs/FINDINGS.md`.
- Behavior can depend on the host (missing browser, missing API keys, no git). Servers that cannot start are reported as init-failed rather than silently skipped.

## Safety

- Each server runs in `.work/<id>/` with a marker file; mcp-probe refuses to delete a non-empty directory without the marker.
- Proxy env vars are removed from child processes by default so the localhost canary works; `sandbox.preserveProxy` restores them.
- Write probes target canary paths and clean up; the destructive-tool default is "do not call".
- Reports redact secret-shaped env values, credential patterns, home paths and long payloads.
