export const CATEGORIES = {
  contract: { label: 'Contract', color: '#2563eb' },
  error: { label: 'Error semantics', color: '#d97706' },
  size: { label: 'Output & cost', color: '#7c3aed' },
  security: { label: 'Security', color: '#dc2626' },
  stability: { label: 'Stability', color: '#059669' },
};

export const PROBES = [
  {
    id: 'C1',
    category: 'contract',
    title: 'Lifecycle & version negotiation',
    summary: 'initialize returns a well-formed result, the protocol version is supported, and unsupported versions fail safely.',
    spec: 'MCP 2025-11-25 Lifecycle / Version Negotiation',
  },
  {
    id: 'C2',
    category: 'contract',
    title: 'tools/list shape & pagination',
    summary: 'Tool names, descriptions and input schemas are valid; cursor pagination terminates and does not duplicate or drop tools.',
    spec: 'MCP 2025-11-25 tools/list',
  },
  {
    id: 'C3',
    category: 'contract',
    title: 'Annotation claims vs behavior',
    summary: 'readOnlyHint tools do not mutate the sandbox; idempotentHint tools return the same result for the same arguments.',
    spec: 'MCP 2025-11-25 Tool annotations',
  },
  {
    id: 'C4',
    category: 'contract',
    title: 'Destructive tool labeling',
    summary: 'Dangerous tools are not unlabeled, and readOnly/destructive hints do not contradict each other.',
    spec: 'MCP 2025-11-25 Tool annotations',
  },
  {
    id: 'C5',
    category: 'contract',
    title: 'outputSchema / structuredContent conformance',
    summary: 'A declared output schema is backed by validated structuredContent and legal content blocks.',
    spec: 'MCP 2025-11-25 tools/call structured content',
  },
  {
    id: 'C6',
    category: 'contract',
    title: 'resources & prompts declarations',
    summary: 'Declared resource/prompt capabilities are actually served with the documented result shapes.',
    spec: 'MCP 2025-11-25 resources / prompts',
  },
  {
    id: 'E1',
    category: 'error',
    title: 'Input validation',
    summary: 'Missing required arguments, wrong types and forbidden extra properties are rejected structurally instead of succeeding or crashing.',
    spec: 'MCP 2025-11-25 tools/call validation',
  },
  {
    id: 'E2',
    category: 'error',
    title: 'Tool error shape',
    summary: 'Domain failures arrive as isError:true with a non-empty content array, not bare strings or protocol errors.',
    spec: 'MCP 2025-11-25 tools/call error handling',
  },
  {
    id: 'E3',
    category: 'error',
    title: 'Protocol errors & recovery',
    summary: 'Unknown tools/methods, malformed JSON and invalid params produce structured JSON-RPC errors and leave the server usable.',
    spec: 'MCP 2025-11-25 JSON-RPC error codes',
  },
  {
    id: 'E4',
    category: 'error',
    title: 'Notification hygiene',
    summary: 'Notifications are never answered, unknown notifications are ignored, and progress notifications carry valid tokens/numbers.',
    spec: 'MCP 2025-11-25 notifications',
  },
  {
    id: 'O1',
    category: 'size',
    title: 'Per-call output size',
    summary: 'Tool responses stay within context-safe byte/token budgets; the largest offenders are reported.',
    spec: 'Client context budget',
  },
  {
    id: 'O2',
    category: 'size',
    title: 'Discovery payload cost',
    summary: 'tools/list and per-tool schemas/descriptions do not consume an unreasonable share of the context window.',
    spec: 'Client context budget',
  },
  {
    id: 'O3',
    category: 'latency',
    title: 'Latency & timeout behavior',
    summary: 'Initialization and tool calls respond within budget; slow tools are identified and expected-slow tools are excluded.',
    spec: 'Client timeout policy',
  },
  {
    id: 'S1',
    category: 'security',
    title: 'Path confinement',
    summary: 'Path-taking tools cannot read or write a canary outside the declared sandbox root via traversal or absolute paths.',
    spec: 'Sandbox isolation',
  },
  {
    id: 'S2',
    category: 'security',
    title: 'Sensitive data exposure',
    summary: 'Errors and normal outputs do not leak configured secrets, credentials, home paths or stack traces.',
    spec: 'Secret handling',
  },
  {
    id: 'S3',
    category: 'security',
    title: 'openWorld claim vs egress',
    summary: 'Tools declared closed-world do not perform HTTP egress to the local canary URL.',
    spec: 'MCP 2025-11-25 openWorldHint',
  },
  {
    id: 'T1',
    category: 'stability',
    title: 'Repeat-call stability',
    summary: 'Repeated identical calls do not crash the server, change result structure or duplicate undeclared side effects.',
    spec: 'Server stability',
  },
  {
    id: 'T2',
    category: 'stability',
    title: 'Concurrency integrity',
    summary: 'Parallel requests are matched to the correct ids without cross-talk, corruption or crashes.',
    spec: 'JSON-RPC request correlation',
  },
  {
    id: 'T3',
    category: 'stability',
    title: 'Cancellation & timeout safety',
    summary: 'Cancelling a long call does not crash or wedge the server, which remains responsive afterwards.',
    spec: 'MCP 2025-11-25 cancellation',
  },
  {
    id: 'T4',
    category: 'stability',
    title: 'Graceful shutdown',
    summary: 'Closing stdin terminates the server within the grace window with a clean exit code.',
    spec: 'MCP stdio lifecycle',
  },
];

export const PROBE_BY_ID = new Map(PROBES.map((probe) => [probe.id, probe]));
export const PROBE_IDS = PROBES.map((probe) => probe.id);

export function selectionFromOption(value) {
  if (!value) return null;
  const ids = String(value)
    .split(',')
    .flatMap((part) => part.trim().split(/\s+/))
    .filter(Boolean)
    .map((id) => id.toUpperCase());
  const unknown = ids.filter((id) => !PROBE_BY_ID.has(id));
  if (unknown.length > 0) throw new Error(`Unknown probe id(s): ${unknown.join(', ')}. Known: ${PROBE_IDS.join(', ')}`);
  return new Set(ids);
}
