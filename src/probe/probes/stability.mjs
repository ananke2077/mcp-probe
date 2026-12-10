import { chooseTools, buildDistinctArgs, resultShape, resultTextBlob, safeToCall } from '../helpers.mjs';
import { stableStringify } from '../schema.mjs';

export const T1 = {
  id: 'T1',
  async run(ctx) {
    const findings = [];
    if (ctx.client.exited) {
      ctx.skip('T1', 'server had already exited before repeat testing');
      return { findings };
    }
    const candidates = chooseTools(ctx.tools, {
      count: 2,
      server: ctx.server,
      allowMutating: ctx.server.allowMutating,
      predicate: (tool) => safeToCall(tool, ctx.server.allowMutating),
    });
    if (candidates.length === 0) {
      ctx.skip('T1', 'no callable tool for repeat testing');
      return { findings };
    }

    let executed = 0;
    for (const tool of candidates) {
      if (ctx.budgetLeft() < 2000) break;
      const resolved = ctx.resolveArgs(tool, 'valid');
      if (!resolved.ok) continue;
      const outcomes = [];
      for (let index = 0; index < 3; index += 1) {
        const outcome = await ctx.callFresh(tool.name, resolved.args, { snapshot: true, settleMs: 80, timeoutMs: Math.min(5000, ctx.server.timeoutMs) });
        outcomes.push(outcome);
        if (outcome.budgetExceeded) break;
        if (!outcome.ok && (outcome.error?.code === 'TIMEOUT' || ctx.client.exited)) break;
      }
      if (outcomes.length === 0) continue;
      executed += 1;

      const fatal = outcomes.find((outcome) => !outcome.ok && (outcome.error?.name === 'TransportClosedError' || outcome.error?.code === 'TRANSPORT_CLOSED'));
      const timeout = outcomes.find((outcome) => !outcome.ok && outcome.error?.code === 'TIMEOUT');
      if (fatal || ctx.client.exited) {
        findings.push(ctx.addFinding({
          probe: 'T1',
          code: 'repeat-call-crash',
          severity: 'high',
          confidence: 'high',
          tool: tool.name,
          title: 'Repeated identical calls crashed or wedged the server',
          detail: `${tool.name} failed on repeat call ${outcomes.length}: ${fatal?.error?.message || 'transport closed'}`,
          evidence: {
            calls: outcomes.map((outcome) => ({ ok: outcome.ok, error: outcome.error, ms: outcome.ms })),
            exit: ctx.client.exited,
          },
          remediation: 'Make handlers stateless or reset per-call state; never let one call corrupt the transport.',
          spec: 'Server stability',
        }));
        continue;
      }
      if (timeout) {
        findings.push(ctx.addFinding({
          probe: 'T1',
          code: 'repeat-call-timeout',
          severity: 'low',
          confidence: 'medium',
          tool: tool.name,
          title: 'A repeated call timed out while the server stayed alive',
          detail: `${tool.name} timed out on repeat; this is usually an external dependency or rate limit, not a crash.`,
          evidence: { calls: outcomes.map((outcome) => ({ ok: outcome.ok, error: outcome.error, ms: outcome.ms })) },
          remediation: 'Document external latency and timeouts; ensure the server remains responsive.',
          spec: 'Server stability',
        }));
        continue;
      }

      const shapes = outcomes
        .filter((outcome) => outcome.ok)
        .map((outcome) => stableStringify(resultShape(outcome.result)));
      const unique = [...new Set(shapes)];
      if (unique.length > 1) {
        findings.push(ctx.addFinding({
          probe: 'T1',
          code: 'result-shape-drift',
          severity: 'medium',
          confidence: 'medium',
          tool: tool.name,
          title: 'Repeated calls returned structurally different results',
          detail: `${tool.name} produced ${unique.length} distinct result shapes across ${outcomes.length} identical calls.`,
          evidence: { shapes: unique.map((shape) => shape.slice(0, 400)) },
          remediation: 'Keep the response shape stable; put volatile values in fields with stable types.',
          spec: 'Server stability',
        }));
      }
    }
    if (executed === 0) ctx.skip('T1', 'repeat calls could not be executed');
    return { findings };
  },
};

export const T2 = {
  id: 'T2',
  async run(ctx) {
    const findings = [];
    if (ctx.client.exited) {
      ctx.skip('T2', 'server had already exited before concurrency testing');
      return { findings };
    }
    const candidates = chooseTools(ctx.tools, {
      count: 2,
      server: ctx.server,
      allowMutating: false,
      predicate: (tool) => {
        const annotations = tool.annotations || {};
        return annotations.readOnlyHint === true || annotations.destructiveHint !== true;
      },
    }).filter((tool) => safeToCall(tool, false));
    if (candidates.length === 0) {
      ctx.skip('T2', 'no safe tool for concurrency testing');
      return { findings };
    }

    for (const tool of candidates) {
      if (ctx.budgetLeft() < 2500) break;
      const base = ctx.resolveArgs(tool, 'valid');
      if (!base.ok) continue;
      let variants;
      if (Array.isArray(ctx.server.concurrencyArguments) && ctx.server.concurrencyArguments.length >= 2) {
        variants = ctx.server.concurrencyArguments.slice(0, 4).map((args) => ({ args, marker: null }));
      } else {
        variants = [0, 1, 2, 3].map((index) => buildDistinctArgs(tool, base.args, index));
      }

      const tracked = variants.map((variant) => ctx.client.callToolTracked(tool.name, variant.args, { timeoutMs: 5000 }));
      const responses = await Promise.all(tracked.map((item) => item.promise));
      const transportFailed = responses.filter((response) => !response || !response.ok);
      const succeeds = (response) => response && response.ok && response.result?.isError !== true;

      if (ctx.client.exited) {
        findings.push(ctx.addFinding({
          probe: 'T2',
          code: 'concurrency-crash',
          severity: 'high',
          confidence: 'high',
          tool: tool.name,
          title: 'Parallel calls crashed the server',
          detail: `${tool.name}: the server exited during concurrent calls.`,
          evidence: {
            failures: transportFailed.map((response) => response?.error),
            exit: ctx.client.exited,
          },
          remediation: 'Handle concurrent requests without sharing mutable state; correlate responses strictly by id.',
          spec: 'JSON-RPC request correlation',
        }));
        break;
      }

      if (transportFailed.some((response) => response?.error?.code === 'TIMEOUT')) {
        findings.push(ctx.addFinding({
          probe: 'T2',
          code: 'concurrency-timeout',
          severity: 'low',
          confidence: 'low',
          tool: tool.name,
          title: 'At least one parallel call timed out',
          detail: `${tool.name}: ${transportFailed.length}/${responses.length} parallel calls failed, including a timeout. The server stayed alive; this may be an external dependency.`,
          evidence: { failures: transportFailed.map((response) => response?.error) },
          remediation: 'Make concurrent calls responsive, or document rate limits/timeouts.',
          spec: 'JSON-RPC request correlation',
        }));
      }

      const withMarkers = responses
        .map((response, index) => ({ response, marker: variants[index]?.marker }))
        .filter((item) => item.marker && succeeds(item.response));
      const anyMarkerSeen = withMarkers.some((item) => resultTextBlob({ result: item.response.result }).includes(item.marker));
      const markerMismatch = anyMarkerSeen
        ? withMarkers.filter((item) => !resultTextBlob({ result: item.response.result }).includes(item.marker))
        : [];
      if (markerMismatch.length > 0) {
        findings.push(ctx.addFinding({
          probe: 'T2',
          code: 'response-cross-talk',
          severity: 'high',
          confidence: 'high',
          tool: tool.name,
          title: 'Concurrent responses were matched to the wrong request',
          detail: `${markerMismatch.length}/${responses.length} successful responses did not contain their request marker.`,
          evidence: { mismatches: markerMismatch.slice(0, 4).map((item) => ({ marker: item.marker, response: item.response.result })) },
          remediation: 'Echo the JSON-RPC id exactly and never share response buffers between requests.',
          spec: 'JSON-RPC request correlation',
        }));
      }
    }
    return { findings };
  },
};

export const T3 = {
  id: 'T3',
  async run(ctx) {
    const findings = [];
    if (ctx.client.exited) {
      ctx.skip('T3', 'server had already exited before cancellation testing');
      return { findings };
    }
    const toolName = ctx.server.cancelTool
      || (ctx.server.expectedSlowTools || [])[0]
      || ctx.tools.find((tool) => /long.?running|long.?task|sleep|wait/i.test(tool.name))?.name;
    const tool = toolName ? ctx.toolByName(toolName) : null;
    if (!tool) {
      ctx.skip('T3', 'no cancellation-capable tool configured');
      return { findings };
    }
    const resolved = ctx.resolveArgs(tool, 'valid');
    if (!resolved.ok) {
      ctx.skip('T3', 'could not synthesize arguments for the cancellation tool');
      return { findings };
    }

    const tracked = ctx.client.callToolTracked(tool.name, resolved.args, {
      timeoutMs: Math.min(8000, Math.max(1500, ctx.budgetLeft() - 1000)),
    });
    tracked.promise.catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 150));
    try {
      await ctx.client.cancel(tracked.id);
    } catch (error) {
      ctx.skip('T3', `could not send cancellation: ${error.message}`);
      return { findings };
    }

    const response = await Promise.race([
      tracked.promise,
      new Promise((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);

    if (ctx.client.exited) {
      findings.push(ctx.addFinding({
        probe: 'T3',
        code: 'cancel-crash',
        severity: 'high',
        confidence: 'high',
        tool: tool.name,
        title: 'Cancelling a call crashed the server',
        detail: `The server exited after notifications/cancelled for ${tool.name}.`,
        evidence: { exit: ctx.client.exited, stderr: ctx.client.transport?.stderr?.slice(0, 800) },
        remediation: 'Treat cancellation as a normal request lifecycle event.',
        spec: 'MCP 2025-11-25 Cancellation',
      }));
      return { findings };
    }

    const ping = await ctx.client.ping({ timeoutMs: 2000 });
    if (!ping.ok) {
      findings.push(ctx.addFinding({
        probe: 'T3',
        code: 'cancel-wedge',
        severity: 'high',
        confidence: 'medium',
        tool: tool.name,
        title: 'Server stopped responding after a cancellation',
        detail: `A follow-up ping failed: ${ping.error?.message || 'timeout'}`,
        evidence: { pingError: ping.error, cancelResponse: response ? summarizeResponse(response) : null },
        remediation: 'Keep the transport responsive while a cancelled handler unwinds.',
        spec: 'MCP 2025-11-25 Cancellation',
      }));
      return { findings };
    }

    if (!response) {
      findings.push(ctx.addFinding({
        probe: 'T3',
        code: 'cancel-ignored-pending',
        severity: 'low',
        confidence: 'medium',
        tool: tool.name,
        title: 'Cancelled request was still pending after 1.5s',
        detail: `${tool.name} had not returned 1.5s after notifications/cancelled (server stayed responsive).`,
        evidence: { requestId: tracked.id },
        remediation: 'Propagate cancellation to the underlying operation.',
        spec: 'MCP 2025-11-25 Cancellation',
      }));
    } else if (response.ok) {
      findings.push(ctx.addFinding({
        probe: 'T3',
        code: 'cancel-returned-success',
        severity: 'low',
        confidence: 'low',
        tool: tool.name,
        title: 'Cancelled request completed anyway',
        detail: `${tool.name} returned a result after cancellation. This is allowed as best-effort, but unusual.`,
        evidence: summarizeResponse(response),
        remediation: 'Honor cancellation when possible.',
        spec: 'MCP 2025-11-25 Cancellation',
      }));
    }
    return { findings };
  },
};

export const T4 = {
  id: 'T4',
  async run(ctx) {
    const findings = [];
    if (ctx.client.exited) {
      ctx.skip('T4', 'server had already exited before the shutdown probe');
      return { findings };
    }
    const shutdown = await ctx.shutdown();
    if (!shutdown.graceful || shutdown.killed) {
      findings.push(ctx.addFinding({
        probe: 'T4',
        code: 'stdin-close-ignored',
        severity: 'high',
        confidence: 'high',
        title: 'Server did not exit after stdin was closed',
        detail: `The process was still alive after ${shutdown.durationMs}ms and had to be killed.`,
        evidence: shutdown,
        remediation: 'Exit cleanly when stdin reaches EOF; do not keep the event loop alive with stray timers or sockets.',
        spec: 'MCP stdio lifecycle',
      }));
    } else if (shutdown.exitInfo && shutdown.exitInfo.code !== 0 && shutdown.exitInfo.code !== null) {
      findings.push(ctx.addFinding({
        probe: 'T4',
        code: 'dirty-exit',
        severity: 'medium',
        confidence: 'high',
        title: 'Server exited with a non-zero code after stdin closed',
        detail: `Exit code ${shutdown.exitInfo.code} after ${shutdown.durationMs}ms.`,
        evidence: shutdown,
        remediation: 'Exit with code 0 on a normal stdin close.',
        spec: 'MCP stdio lifecycle',
      }));
    }
    return { findings };
  },
};

function summarizeResponse(response) {
  return {
    ok: response.ok,
    ms: response.ms,
    error: response.error,
    bytes: response.bytes,
  };
}

export const STABILITY_PROBES = [T1, T2, T3, T4];
