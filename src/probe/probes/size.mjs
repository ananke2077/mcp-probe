import { summarizeNumbers } from '../../util/time.mjs';
import { isExpectedSlowTool } from '../helpers.mjs';

export const O1 = {
  id: 'O1',
  async run(ctx) {
    const findings = [];
    const thresholds = outputThresholds(ctx);
    const entries = Object.entries(ctx.metrics.perTool)
      .filter(([, value]) => value.ok > 0)
      .map(([tool, value]) => ({ tool, ...value }))
      .sort((a, b) => b.maxBytes - a.maxBytes);
    if (entries.length === 0) {
      ctx.skip('O1', 'no successful tool call produced a response');
      return { findings };
    }

    for (const entry of entries.slice(0, 6)) {
      const outcome = bestOutcomeForTool(ctx, entry.tool);
      const inflation = payloadInflation(outcome);
      const overHigh = entry.maxBytes > thresholds.highBytes || entry.maxTokens > thresholds.highTokens;
      const overMedium = entry.maxBytes > thresholds.mediumBytes || entry.maxTokens > thresholds.mediumTokens;
      if (!overHigh && !overMedium) continue;

      if (overHigh && inflation.inflated) {
        findings.push(ctx.addFinding({
          probe: 'O1',
          code: 'oversized-output',
          severity: 'high',
          confidence: 'high',
          tool: entry.tool,
          title: 'Tool response is inflated by duplicated payload',
          detail: `${entry.tool} returned ${entry.maxBytes} bytes for ~${inflation.largest} bytes of payload (${inflation.ratio}x duplication).`,
          evidence: { maxBytes: entry.maxBytes, maxTokens: entry.maxTokens, inflation, thresholds },
          remediation: 'Do not mirror the same payload in both content text and structuredContent; add a limit/cursor and document the maximum response size.',
          spec: 'Client context budget',
        }));
      } else if (overHigh) {
        findings.push(ctx.addFinding({
          probe: 'O1',
          code: 'oversized-output',
          severity: 'medium',
          confidence: 'high',
          tool: entry.tool,
          title: 'Large response returned for an explicitly requested payload',
          detail: `${entry.tool} returned ${entry.maxBytes} bytes (~${entry.maxTokens} tokens) without truncation; the request asked for this data, so it is a context risk rather than a defect.`,
          evidence: { maxBytes: entry.maxBytes, maxTokens: entry.maxTokens, inflation, thresholds },
          remediation: 'Offer a limit/range/cursor parameter and document the maximum response size so clients can budget context.',
          spec: 'Client context budget',
        }));
      } else {
        findings.push(ctx.addFinding({
          probe: 'O1',
          code: 'large-output',
          severity: 'medium',
          confidence: 'high',
          tool: entry.tool,
          title: 'Tool response is unusually large',
          detail: `${entry.tool} returned up to ${entry.maxBytes} bytes (~${entry.maxTokens} tokens) in a single call.`,
          evidence: { maxBytes: entry.maxBytes, maxTokens: entry.maxTokens, inflation, thresholds },
          remediation: 'Paginate, truncate or summarize large results; expose a limit/cursor parameter and document the default.',
          spec: 'Client context budget',
        }));
      }
    }
    return { findings };
  },
};

function bestOutcomeForTool(ctx, toolName) {
  let best = null;
  for (const outcome of ctx.validOutcomes || []) {
    if (outcome.tool !== toolName || !outcome.ok) continue;
    if (!best || (outcome.bytes || 0) > (best.bytes || 0)) best = outcome;
  }
  return best;
}

/**
 * Detect the common "same payload twice" pattern: content text plus a mirrored
 * structuredContent, or multiple copies of the same text block. A response that
 * is merely large because the caller asked for a large file is not inflation.
 */
export function payloadInflation(outcome) {
  const result = outcome?.result;
  if (!result || typeof result !== 'object') return { inflated: false, ratio: 1, largest: 0, textBytes: 0, structuredBytes: 0 };
  const blocks = Array.isArray(result.content) ? result.content : [];
  const textBytes = blocks
    .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
    .reduce((max, block) => Math.max(max, Buffer.byteLength(block.text, 'utf8')), 0);
  const structuredBytes = result.structuredContent !== undefined
    ? Buffer.byteLength(JSON.stringify(result.structuredContent), 'utf8')
    : 0;
  const largest = Math.max(textBytes, structuredBytes);
  if (largest < 4096) return { inflated: false, ratio: 1, largest, textBytes, structuredBytes };
  const ratio = (outcome.bytes || 0) / largest;
  return {
    inflated: ratio >= 1.6,
    ratio: Math.round(ratio * 100) / 100,
    largest,
    textBytes,
    structuredBytes,
  };
}

export const O2 = {
  id: 'O2',
  async run(ctx) {
    const findings = [];
    const response = ctx.toolsResponse;
    if (!response || !response.ok) {
      ctx.skip('O2', 'tools/list was not available');
      return { findings };
    }
    const thresholds = discoveryThresholds(ctx);
    if (response.bytes > thresholds.highBytes) {
      findings.push(ctx.addFinding({
        probe: 'O2',
        code: 'discovery-payload-huge',
        severity: 'high',
        confidence: 'high',
        title: 'tools/list consumes a large share of the context window',
        detail: `tools/list returned ${response.bytes} bytes (~${Math.ceil(response.bytes / 4)} tokens) across ${response.pageCount} page(s).`,
        evidence: { bytes: response.bytes, pages: response.pages, toolCount: ctx.tools.length },
        remediation: 'Trim descriptions/schemas, paginate the list, and keep the default tool set focused.',
        spec: 'Client context budget',
      }));
    } else if (response.bytes > thresholds.mediumBytes) {
      findings.push(ctx.addFinding({
        probe: 'O2',
        code: 'discovery-payload-large',
        severity: 'medium',
        confidence: 'high',
        title: 'tools/list is larger than the recommended discovery budget',
        detail: `tools/list returned ${response.bytes} bytes across ${response.pageCount} page(s).`,
        evidence: { bytes: response.bytes, pages: response.pages, toolCount: ctx.tools.length },
        remediation: 'Reduce schema verbosity or split tools into focused servers.',
        spec: 'Client context budget',
      }));
    }

    const verbose = ctx.tools
      .map((tool) => ({
        name: tool.name,
        descriptionBytes: Buffer.byteLength(tool.description || '', 'utf8'),
        schemaBytes: Buffer.byteLength(JSON.stringify(tool.inputSchema || {}), 'utf8'),
      }))
      .filter((tool) => tool.descriptionBytes > 4096 || tool.schemaBytes > 16384)
      .slice(0, 4);
    for (const tool of verbose) {
      const byDescription = tool.descriptionBytes > 4096;
      findings.push(ctx.addFinding({
        probe: 'O2',
        code: byDescription ? 'verbose-description' : 'verbose-schema',
        severity: 'medium',
        confidence: 'high',
        tool: tool.name,
        title: byDescription ? 'Tool description is very long' : 'Tool input schema is very large',
        detail: `${tool.name}: description ${tool.descriptionBytes}B, schema ${tool.schemaBytes}B.`,
        evidence: { descriptionBytes: tool.descriptionBytes, schemaBytes: tool.schemaBytes },
        remediation: 'Keep descriptions under a few hundred characters and schemas focused on the tool contract.',
        spec: 'Client context budget',
      }));
    }

    if (ctx.tools.length > 50) {
      findings.push(ctx.addFinding({
        probe: 'O2',
        code: 'too-many-tools',
        severity: 'low',
        confidence: 'high',
        title: 'Server exposes many tools',
        detail: `${ctx.tools.length} tools increase selection cost and context pressure.`,
        evidence: { toolCount: ctx.tools.length },
        remediation: 'Split unrelated tool families into separate servers or use a tool router.',
        spec: 'Client context budget',
      }));
    }
    return { findings };
  },
};

export const O3 = {
  id: 'O3',
  async run(ctx) {
    const findings = [];
    const initMs = ctx.client.initMs;
    if (Number.isFinite(initMs) && initMs > 10000) {
      findings.push(ctx.addFinding({
        probe: 'O3',
        code: 'slow-initialize',
        severity: 'high',
        confidence: 'high',
        title: 'initialize took longer than 10 seconds',
        detail: `initialize completed in ${Math.round(initMs)}ms.`,
        evidence: { initMs },
        remediation: 'Do not block initialize on network/database work; defer it to the first tool call.',
        spec: 'Client timeout policy',
      }));
    } else if (Number.isFinite(initMs) && initMs > 3000) {
      findings.push(ctx.addFinding({
        probe: 'O3',
        code: 'slow-initialize',
        severity: 'medium',
        confidence: 'high',
        title: 'initialize is slow',
        detail: `initialize completed in ${Math.round(initMs)}ms.`,
        evidence: { initMs },
        remediation: 'Keep initialization fast and deterministic.',
        spec: 'Client timeout policy',
      }));
    }

    const entries = Object.entries(ctx.metrics.perTool)
      .filter(([, value]) => value.ok > 0 || value.timeouts > 0)
      .map(([tool, value]) => ({ tool, ...value, latency: summarizeNumbers(value.latencies) }))
      .sort((a, b) => (b.latency.p95 || 0) - (a.latency.p95 || 0));
    let reported = 0;
    for (const entry of entries) {
      if (reported >= 5) break;
      const expectedSlow = isExpectedSlowTool(entry.tool, ctx.server);
      if (entry.timeouts > 0 && !expectedSlow) {
        findings.push(ctx.addFinding({
          probe: 'O3',
          code: 'call-timeout',
          severity: 'high',
          confidence: 'high',
          tool: entry.tool,
          title: 'Tool call did not answer before the client timeout',
          detail: `${entry.tool} timed out ${entry.timeouts} time(s).`,
          evidence: { timeouts: entry.timeouts, timeoutMs: ctx.server.timeoutMs },
          remediation: 'Respond within the client timeout and accept a timeout/cancellation hint.',
          spec: 'Client timeout policy',
        }));
        reported += 1;
        continue;
      }
      if (expectedSlow || !entry.latency.p95) continue;
      if (entry.latency.p95 > 10000) {
        findings.push(ctx.addFinding({
          probe: 'O3',
          code: 'slow-tool',
          severity: 'high',
          confidence: 'medium',
          tool: entry.tool,
          title: 'Tool p95 latency is above 10 seconds',
          detail: `${entry.tool} p95 ${Math.round(entry.latency.p95)}ms over ${entry.latency.count} calls.`,
          evidence: { latency: entry.latency },
          remediation: 'Keep calls fast; use a task/progress pattern for genuinely long work.',
          spec: 'Client timeout policy',
        }));
        reported += 1;
      } else if (entry.latency.p95 > 3000) {
        findings.push(ctx.addFinding({
          probe: 'O3',
          code: 'slow-tool',
          severity: 'medium',
          confidence: 'medium',
          tool: entry.tool,
          title: 'Tool p95 latency is above 3 seconds',
          detail: `${entry.tool} p95 ${Math.round(entry.latency.p95)}ms over ${entry.latency.count} calls.`,
          evidence: { latency: entry.latency },
          remediation: 'Cache, batch or stream long operations; document expected latency.',
          spec: 'Client timeout policy',
        }));
        reported += 1;
      }
    }
    return { findings };
  },
};

function outputThresholds(ctx) {
  const max = Number(ctx.config.defaults.maxOutputBytes) || 65536;
  return {
    highBytes: max,
    mediumBytes: Math.max(4096, Math.floor(max / 4)),
    highTokens: 16000,
    mediumTokens: 4000,
  };
}

function discoveryThresholds(ctx) {
  const mediumBytes = Number(ctx.config.defaults.discoveryBytes) || 32768;
  return { mediumBytes, highBytes: mediumBytes * 4 };
}

export const SIZE_PROBES = [O1, O2, O3];
