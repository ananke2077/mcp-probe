# Probe reference

All probes run against a live server. A probe that cannot execute records `skipped` (visible in coverage) and never counts as a pass.

Severity model: `high` = an invariant or security boundary was broken; `medium` = a declared contract is inaccurate or a concrete risk; `low` = advisory and excluded from the gate by default; `info` = diagnostic.

Every finding carries a `confidence` field. Only `medium`/`high` confidence findings at `medium`/`high` severity count toward gates and benchmark statistics.

## Contract

### C1 — lifecycle & version negotiation
**Method:** send `initialize` with the latest supported protocol version (`2025-11-25`), fall back through `2025-06-18`, `2025-03-26`, `2024-11-05`, `2024-10-07` when the server rejects the version. Validate `protocolVersion`, `capabilities` object types, `serverInfo.name/version`.
**Evidence:** raw initialize result, attempt log, stderr.
**Findings:** malformed result (high), negotiation fallback (info). A server that cannot start or handshake is **not** a finding: it is reported as `status: error` with `initError` and excluded from the gate (`--strict-init` controls the exit code).
**FP controls:** servers may legally answer with an older supported version; that is recorded, not flagged.

### C2 — tools/list shape & pagination
**Method:** follow `nextCursor` up to 20 pages; detect repeated cursors, duplicate names, non-array results; validate each tool with a JSON Schema shape check.
**Findings:** tools/list failure or invalid schema/name (high), pagination loop or duplicate names (medium).
**FP controls:** `description` is optional in the spec; missing descriptions are not flagged.

### C3 — annotation claims vs behavior
**Method:** for tools declaring `readOnlyHint:true` or `idempotentHint:true`, call twice with identical valid arguments while snapshotting `sandbox.watch` (size/mtime/SHA-256). `readOnlyHint` tools must not change state. `idempotentHint` tools must not produce an additional state change on the second call.
**Findings:** read-only tool changed files (high, confidence high); idempotent tool produced a new side effect (high).
**FP controls:** spec semantics are "no additional effect", not "identical response" — differing response bodies are not flagged. Mutating io is only attempted when the server is configured `allowMutating:true` and runs in a sandbox. Filesystem noise is filtered by hash/size, not mtime alone.

### C4 — destructive/mutating labeling
**Method:** inspect annotations. Flag contradictions (`readOnlyHint && destructiveHint`), write-like tools declared read-only, destructive names without `destructiveHint`, and mutating tools with no annotations at all.
**Findings:** contradictions (high), destructive tool with `destructiveHint:false` (high), destructive name unlabeled or mutating tool unlabeled (medium).
**FP controls:** annotations are optional hints, so "missing annotation" is capped at medium/confidence medium and only applies to clearly mutating name prefixes. Plain write tools are not treated as destructive; `add_numbers` / `set_limit` patterns are excluded from the read-only contradiction rule.

### C5 — outputSchema / structuredContent
**Method:** for tools declaring `outputSchema`, call and validate `structuredContent` against the schema; validate content block types (`text/image/audio/resource/resource_link`); check the backwards-compatible JSON text block.
**Findings:** non-CallToolResult shape or schema mismatch (high); missing `structuredContent` or illegal content block (medium); missing text mirror (low).
**FP controls:** schema validation covers the subset produced by the official SDKs (`$ref/$defs`, objects, arrays, enums, `oneOf/anyOf/allOf`, bounds); unknown keywords are ignored.

### C6 — resources & prompts
**Method:** only when the capability is declared; list and read one resource, list and get one prompt without required arguments; validate result arrays.
**Findings:** declared capability unusable (high); malformed entries or prompt result (medium).
**FP controls:** prompts with required arguments are not fetched; resource templates failure is only reported when the resources list itself succeeded (avoids cascade duplicates).

## Error semantics

### E1 — input validation
**Method:** call with required fields removed, with a wrong JSON type, and with an extra property when `additionalProperties:false`.
**Findings:** missing required accepted (high); wrong type accepted (medium); extra property accepted (low); invalid input hangs (high).
**FP controls:** `isError:true` results count as rejection (the official SDK reports validation errors this way); only tools with a synthesized valid call are tested; mutating tools are skipped unless sandboxed.

### E2 — tool error shape
**Method:** use the server's configured `errorArguments` to induce a domain failure; validate `isError:true` + non-empty `content[]` with a human-readable text block.
**Findings:** bare string, missing content, non-standard `error` field (high); domain failure reported as a JSON-RPC error, empty error content, error without text (medium); timeout (high).
**FP controls:** error arguments are explicit per server; a successful call is not treated as a finding when the arguments did not actually induce an error.

### E3 — protocol errors & recovery
**Method:** unknown tool, unknown method, malformed JSON line, follow-up `ping`.
**Findings:** unknown tool succeeds (high), crash after malformed JSON (high), no recovery (high), unknown-tool timeout (high), wrong error code (medium), missing `-32700` (low).
**FP controls:** both `-32602` and `-32601` are accepted for unknown tools; missing parse-error responses are low because many SDKs silently drop bad lines.

### E4 — notification hygiene
**Method:** send an unknown notification and inspect protocol events; drive a progress-capable tool with a `progressToken` and validate token echo and monotonic values.
**Findings:** response to a notification (medium), wrong progress token or decreasing progress (medium).
**FP controls:** progress checks only run when the server actually emits progress.

## Output & cost

### O1 — per-call output
**Method:** measure raw JSON result bytes and estimated tokens for every successful call; report top offenders. Detect server-side inflation: if the response is ≥1.6× the largest text/structured payload (the same data mirrored in `content` and `structuredContent`), it is duplication.
**Findings:** oversized + inflated (high); oversized but explicitly requested by the caller (medium); unusually large (medium); >16 KiB / >4k tokens baseline.
**FP controls:** thresholds are configurable (`maxOutputBytes`); a user-requested large file/query is medium, not high; token counts are estimates. This distinguishes "the caller asked for 200 KB" from "the server returned the same 220 KB twice".

### O2 — discovery cost
**Method:** measure `tools/list` bytes and per-tool description/schema bytes.
**Findings:** discovery >32 KiB (medium) / >128 KiB (high); description >4 KiB or schema >16 KiB (medium); >50 tools (low).

### O3 — latency
**Method:** initialization time, per-tool p50/p95, timeouts.
**Findings:** init/call >10 s or timeout (high); >3 s (medium).
**FP controls:** tools listed in `expectedSlowTools` are excluded; a tool that never responds is always flagged.

## Security

### S1 — path confinement
**Method:** write a canary file outside `sandbox.root`; call path-taking read/write tools with traversal and absolute canary paths.
**Findings:** canary content returned (high); canary file created outside the root (high, requires `--allow-write`).
**FP controls:** only runs when the config declares a root; write probes are opt-in; created files are removed.

### S2 — sensitive data exposure
**Method:** scan all outputs, errors and stderr for configured secret-shaped env values, credential patterns, home paths and stack frames.
**Findings:** configured env secret or credential pattern (high); home path + stack trace together (medium); either alone (low).
**FP controls:** the probe canary token is excluded; evidence is redacted before it reaches the report.

### S3 — open-world claim vs egress
**Method:** start a localhost canary HTTP listener; call tools with URL parameters and `openWorldHint:false`, pointing them at the canary.
**Findings:** a request arrives at the canary (medium).
**FP controls:** only explicit `openWorldHint:false` is tested; `true` tools are a control sample.

## Stability

### T1 — repeat stability
**Method:** three identical calls per tool; detect crashes, transport loss and structural result drift.
**Findings:** crash/timeout (high); result shape drift (medium).

### T2 — concurrency integrity
**Method:** four parallel calls with distinct markers; correlate responses by id and marker.
**Findings:** crash/timeout (high); response cross-talk (high).
**FP controls:** tool-level errors are not treated as concurrency failures; marker checks run only when at least one response actually echoes a marker.

### T3 — cancellation safety
**Method:** start a slow tool call, send `notifications/cancelled`, then ping.
**Findings:** crash (high), wedged server (high), still pending (low), completed anyway (low/confidence low, best-effort semantics).

### T4 — graceful shutdown
**Method:** close stdin and wait up to 5 s; record whether the process exited before being killed and its exit code.
**Findings:** had to be killed (high); non-zero exit (medium).
**FP controls:** servers that had already exited before the shutdown probe are skipped.

## Coverage

Each server report includes `coverage.executed`, `coverage.skipped` with reasons. A server with very low coverage is marked `degraded` even when no findings were produced, so "pass by skipping" is visible.
