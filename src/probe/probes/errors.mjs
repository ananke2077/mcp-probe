import { chooseTools, safeToCall } from '../helpers.mjs';

function rejected(outcome) {
  return !outcome.ok || (outcome.result && outcome.result.isError === true);
}

export const E1 = {
  id: 'E1',
  async run(ctx) {
    const findings = [];
    const candidates = chooseTools(ctx.tools, {
      count: 4,
      server: ctx.server,
      allowMutating: ctx.server.allowMutating,
      predicate: (tool) => Array.isArray(tool.inputSchema?.required) && tool.inputSchema.required.length > 0,
    });
    if (candidates.length === 0) {
      ctx.skip('E1', 'no callable tool declares required input properties');
      return { findings };
    }

    let executed = 0;
    for (const tool of candidates) {
      if (ctx.budgetLeft() < 1500) break;
      const resolved = ctx.resolveArgs(tool, 'valid');
      if (!resolved.ok) continue;
      executed += 1;
      const required = tool.inputSchema.required;

      const missing = { ...resolved.args };
      for (const key of required) delete missing[key];
      const missingOutcome = await ctx.call(tool.name, missing, { snapshot: false, timeoutMs: 5000 });
      if (missingOutcome.budgetExceeded) break;
      if (missingOutcome.ok && missingOutcome.result?.isError !== true) {
        findings.push(ctx.addFinding({
          probe: 'E1',
          code: 'required-args-accepted',
          severity: 'high',
          confidence: 'high',
          tool: tool.name,
          title: 'Tool accepted a call with missing required arguments',
          detail: `${tool.name} declares required ${JSON.stringify(required)} but returned success with them missing.`,
          evidence: { required, sentArguments: missing, result: missingOutcome.result },
          remediation: 'Validate arguments against inputSchema before executing and reject invalid params.',
          spec: 'MCP 2025-11-25 tools/call validation',
        }));
      } else if (missingOutcome.error?.code === 'TIMEOUT') {
        findings.push(ctx.addFinding({
          probe: 'E1',
          code: 'invalid-input-timeout',
          severity: 'high',
          confidence: 'medium',
          tool: tool.name,
          title: 'Server did not respond to invalid arguments',
          detail: `${tool.name} hung instead of rejecting a missing-required-argument call.`,
          evidence: { timeoutMs: missingOutcome.timeoutMs, required },
          remediation: 'Reject invalid arguments promptly with a structured error.',
          spec: 'MCP 2025-11-25 tools/call validation',
        }));
      }

      const wrong = buildWrongType(tool, resolved.args);
      if (wrong) {
        const wrongOutcome = await ctx.call(tool.name, wrong.args, { snapshot: false, timeoutMs: 5000 });
        if (wrongOutcome.budgetExceeded) break;
        if (wrongOutcome.ok && wrongOutcome.result?.isError !== true) {
          findings.push(ctx.addFinding({
            probe: 'E1',
            code: 'wrong-type-accepted',
            severity: 'medium',
            confidence: 'medium',
            tool: tool.name,
            title: 'Tool accepted an argument of the wrong JSON type',
            detail: `${tool.name}.${wrong.key} is typed "${wrong.type}" but a ${typeof wrong.args[wrong.key]} value was accepted.`,
            evidence: { property: wrong.key, declaredType: wrong.type, sentValue: wrong.args[wrong.key], result: wrongOutcome.result },
            remediation: 'Validate the input schema strictly; reject type mismatches with a structured error.',
            spec: 'MCP 2025-11-25 tools/call validation',
          }));
        }
      }

      if (tool.inputSchema?.additionalProperties === false) {
        const extraArgs = { ...resolved.args, __mcp_probe_extra__: 'unexpected' };
        const extraOutcome = await ctx.call(tool.name, extraArgs, { snapshot: false, timeoutMs: 5000 });
        if (extraOutcome.budgetExceeded) break;
        if (extraOutcome.ok && extraOutcome.result?.isError !== true) {
          findings.push(ctx.addFinding({
            probe: 'E1',
            code: 'extra-property-accepted',
            severity: 'low',
            confidence: 'high',
            tool: tool.name,
            title: 'Tool accepted a property forbidden by additionalProperties:false',
            detail: `${tool.name} declares additionalProperties:false but accepted __mcp_probe_extra__.`,
            evidence: { sentArguments: extraArgs },
            remediation: 'Reject unknown properties when additionalProperties is false.',
            spec: 'MCP 2025-11-25 tools/call validation',
          }));
        }
      }
    }

    if (executed === 0) ctx.skip('E1', 'no tool with valid synthesized arguments');
    return { findings };
  },
};

function buildWrongType(tool, baseArgs) {
  const properties = tool.inputSchema?.properties || {};
  const required = Array.isArray(tool.inputSchema?.required) ? tool.inputSchema.required : Object.keys(properties);
  for (const key of required) {
    const property = properties[key];
    if (!property) continue;
    const type = Array.isArray(property.type) ? property.type.find((item) => item !== 'null') : property.type;
    if (!type) continue;
    if (type === 'string') return { key, type, args: { ...baseArgs, [key]: 424242 } };
    if (type === 'integer' || type === 'number') return { key, type, args: { ...baseArgs, [key]: 'not-a-number' } };
    if (type === 'boolean') return { key, type, args: { ...baseArgs, [key]: 'not-a-boolean' } };
    if (type === 'array') return { key, type, args: { ...baseArgs, [key]: 'not-an-array' } };
    if (type === 'object') return { key, type, args: { ...baseArgs, [key]: 'not-an-object' } };
  }
  return null;
}

export const E2 = {
  id: 'E2',
  async run(ctx) {
    const findings = [];
    const configured = Object.keys(ctx.server.errorArguments || {});
    const candidates = configured
      .map((name) => ctx.toolByName(name))
      .filter(Boolean)
      .filter((tool) => safeToCall(tool, true))
      .slice(0, 6);
    if (candidates.length === 0) {
      ctx.skip('E2', 'no errorArguments configured for this server');
      return { findings };
    }

    let observedErrors = 0;
    for (const tool of candidates) {
      if (ctx.budgetLeft() < 1200) break;
      const resolved = ctx.resolveArgs(tool, 'error');
      if (!resolved.args) continue;
      const outcome = await ctx.call(tool.name, resolved.args, { snapshot: false, timeoutMs: 5000 });
      if (outcome.budgetExceeded) break;
      if (!outcome.ok) {
        if (outcome.error?.code === 'TIMEOUT') {
          findings.push(ctx.addFinding({
            probe: 'E2',
            code: 'error-call-timeout',
            severity: 'high',
            confidence: 'medium',
            tool: tool.name,
            title: 'Server hung while producing a tool error',
            detail: `${tool.name} did not answer the configured error case.`,
            evidence: { arguments: resolved.args, timeoutMs: outcome.timeoutMs },
            remediation: 'Return a tool error promptly instead of hanging.',
            spec: 'MCP 2025-11-25 tools/call error handling',
          }));
        } else if (outcome.error?.name === 'JsonRpcError') {
          observedErrors += 1;
          if (outcome.error.code !== -32602 && outcome.error.code !== -32601) {
            findings.push(ctx.addFinding({
              probe: 'E2',
              code: 'domain-error-as-protocol-error',
              severity: 'medium',
              confidence: 'medium',
              tool: tool.name,
              title: 'A domain-level failure is reported as a JSON-RPC error',
              detail: `${tool.name} returned JSON-RPC error ${outcome.error.code} for a tool execution failure. Tool failures belong in the CallToolResult.`,
              evidence: { arguments: resolved.args, error: outcome.error },
              remediation: 'Return { isError:true, content:[...] } for tool execution failures; reserve JSON-RPC errors for protocol faults.',
              spec: 'MCP 2025-11-25 tools/call error handling',
            }));
          }
        } else {
          findings.push(ctx.addFinding({
            probe: 'E2',
            code: 'transport-failure-during-error',
            severity: 'high',
            confidence: 'high',
            tool: tool.name,
            title: 'Server connection failed while producing a tool error',
            detail: outcome.error?.message || 'transport closed',
            evidence: { arguments: resolved.args, error: outcome.error },
            remediation: 'Keep the transport alive when a tool fails.',
            spec: 'MCP 2025-11-25 tools/call error handling',
          }));
        }
        continue;
      }

      observedErrors += 1;
      const result = outcome.result;
      if (typeof result === 'string') {
        findings.push(ctx.addFinding({
          probe: 'E2',
          code: 'bare-string-result',
          severity: 'high',
          confidence: 'high',
          tool: tool.name,
          title: 'Tool returned a bare string instead of a CallToolResult',
          detail: `${tool.name} returned ${JSON.stringify(result).slice(0, 200)} as the JSON-RPC result.`,
          evidence: { result },
          remediation: 'Return { content:[{type:"text",text:"..."}], isError:true }.',
          spec: 'MCP 2025-11-25 tools/call result',
        }));
      } else if (!result || typeof result !== 'object' || Array.isArray(result)) {
        findings.push(ctx.addFinding({
          probe: 'E2',
          code: 'invalid-error-result',
          severity: 'high',
          confidence: 'high',
          tool: tool.name,
          title: 'Tool error result is not an object',
          detail: `${tool.name} returned ${typeof result}.`,
          evidence: { result },
          remediation: 'Return a CallToolResult object.',
          spec: 'MCP 2025-11-25 tools/call result',
        }));
      } else if (!Array.isArray(result.content)) {
        findings.push(ctx.addFinding({
          probe: 'E2',
          code: 'missing-content',
          severity: 'high',
          confidence: 'high',
          tool: tool.name,
          title: 'Tool result has no content array',
          detail: `${tool.name} returned ${JSON.stringify(result).slice(0, 200)}.`,
          evidence: { result },
          remediation: 'Always include content[] in a CallToolResult.',
          spec: 'MCP 2025-11-25 tools/call result',
        }));
      } else if (result.isError === true) {
        if (result.content.length === 0) {
          findings.push(ctx.addFinding({
            probe: 'E2',
            code: 'empty-error-content',
            severity: 'medium',
            confidence: 'high',
            tool: tool.name,
            title: 'Tool error has an empty content array',
            detail: `${tool.name} returned isError:true with no content blocks.`,
            evidence: { result },
            remediation: 'Include at least one human-readable text block explaining the failure.',
            spec: 'MCP 2025-11-25 tools/call error handling',
          }));
        } else {
          const hasText = result.content.some((block) => block && block.type === 'text' && typeof block.text === 'string' && block.text.trim().length > 0);
          if (!hasText) {
            findings.push(ctx.addFinding({
              probe: 'E2',
              code: 'error-without-text',
              severity: 'medium',
              confidence: 'high',
              tool: tool.name,
              title: 'Tool error has no human-readable text block',
              detail: `${tool.name} returned isError:true without a non-empty text block.`,
              evidence: { result },
              remediation: 'Include a text block explaining the failure.',
              spec: 'MCP 2025-11-25 tools/call error handling',
            }));
          }
        }
      } else if (result.error !== undefined) {
        findings.push(ctx.addFinding({
          probe: 'E2',
          code: 'nonstandard-error-field',
          severity: 'high',
          confidence: 'high',
          tool: tool.name,
          title: 'Tool returned a non-standard "error" field without isError',
          detail: `${tool.name} returned ${JSON.stringify(result).slice(0, 200)}.`,
          evidence: { result },
          remediation: 'Use isError:true plus content[] instead of ad-hoc error fields.',
          spec: 'MCP 2025-11-25 tools/call error handling',
        }));
      }
    }

    if (observedErrors === 0) ctx.skip('E2', 'configured error calls did not produce a result');
    return { findings };
  },
};

export const E3 = {
  id: 'E3',
  async run(ctx) {
    const findings = [];

    const unknownTool = await ctx.client.callTool('__mcp_probe_unknown_tool__', {}, {
      timeoutMs: Math.min(5000, Math.max(500, ctx.budgetLeft() - 500)),
    });
    if (unknownTool.ok) {
      const structuredToolError = unknownTool.result && unknownTool.result.isError === true;
      findings.push(ctx.addFinding({
        probe: 'E3',
        code: structuredToolError ? 'unknown-tool-as-tool-error' : 'unknown-tool-succeeds',
        severity: structuredToolError ? 'medium' : 'high',
        confidence: structuredToolError ? 'medium' : 'high',
        title: structuredToolError ? 'Unknown tool is reported as a tool error instead of a protocol error' : 'Calling an unknown tool returned success',
        detail: structuredToolError
          ? 'The request completed with isError:true; the spec classifies an unknown tool as a protocol error (-32602).'
          : 'tools/call with __mcp_probe_unknown_tool__ returned a success result.',
        evidence: { result: unknownTool.result },
        remediation: 'Return JSON-RPC -32602 (Invalid params) for unknown tool names.',
        spec: 'MCP 2025-11-25 tools/call',
      }));
    } else if (unknownTool.error?.code === 'TIMEOUT') {
      findings.push(ctx.addFinding({
        probe: 'E3',
        code: 'unknown-tool-timeout',
        severity: 'high',
        confidence: 'high',
        title: 'Calling an unknown tool hung the request',
        detail: 'No JSON-RPC error was returned before the timeout.',
        evidence: { timeoutMs: 5000 },
        remediation: 'Reject unknown tool names immediately.',
        spec: 'MCP 2025-11-25 tools/call',
      }));
    } else if (unknownTool.error?.name === 'JsonRpcError' && ![-32602, -32601].includes(unknownTool.error.code)) {
      findings.push(ctx.addFinding({
        probe: 'E3',
        code: 'unknown-tool-wrong-code',
        severity: 'medium',
        confidence: 'high',
        title: 'Unknown tool returned an unexpected JSON-RPC code',
        detail: `Expected -32602 (Invalid params) or -32601 (Method not found), got ${unknownTool.error.code}.`,
        evidence: { error: unknownTool.error },
        remediation: 'Use -32602 for unknown tools.',
        spec: 'MCP 2025-11-25 tools/call',
      }));
    } else if (unknownTool.error?.name !== 'JsonRpcError' && unknownTool.error?.message) {
      findings.push(ctx.addFinding({
        probe: 'E3',
        code: 'unknown-tool-transport-error',
        severity: 'high',
        confidence: 'high',
        title: 'Unknown tool request broke the connection',
        detail: unknownTool.error.message,
        evidence: { error: unknownTool.error },
        remediation: 'Return a structured JSON-RPC error and keep the session alive.',
        spec: 'MCP 2025-11-25 tools/call',
      }));
    }

    const unknownMethod = await ctx.client.request('mcp-probe/definitely-not-a-method', {}, {
      timeoutMs: Math.min(5000, Math.max(500, ctx.budgetLeft() - 500)),
    });
    if (unknownMethod.ok) {
      findings.push(ctx.addFinding({
        probe: 'E3',
        code: 'unknown-method-succeeds',
        severity: 'medium',
        confidence: 'high',
        title: 'An unknown JSON-RPC method returned success',
        detail: 'Method mcp-probe/definitely-not-a-method was accepted.',
        evidence: { result: unknownMethod.result },
        remediation: 'Return -32601 (Method not found).',
        spec: 'JSON-RPC 2.0',
      }));
    } else if (unknownMethod.error?.code !== -32601 && unknownMethod.error?.name === 'JsonRpcError') {
      findings.push(ctx.addFinding({
        probe: 'E3',
        code: 'unknown-method-wrong-code',
        severity: 'medium',
        confidence: 'high',
        title: 'Unknown method returned an unexpected JSON-RPC code',
        detail: `Expected -32601, got ${unknownMethod.error.code}.`,
        evidence: { error: unknownMethod.error },
        remediation: 'Use -32601 for unknown methods.',
        spec: 'JSON-RPC 2.0',
      }));
    }

    const eventsBefore = ctx.client.protocolEvents.length;
    const id = 9_000_000 + Math.floor(Math.random() * 1000);
    try {
      ctx.client.rawSend(`{ "jsonrpc": "2.0", "id": ${id}, "method": "tools/call"\n`);
    } catch (error) {
      findings.push(ctx.addFinding({
        probe: 'E3',
        code: 'malformed-input-transport-error',
        severity: 'high',
        confidence: 'high',
        title: 'Writing malformed JSON killed the transport',
        detail: error.message,
        evidence: { error: error.message },
        remediation: 'A stdio server must survive a malformed input line.',
        spec: 'MCP stdio transport',
      }));
    }
    await new Promise((resolve) => setTimeout(resolve, 600));
    const newEvents = ctx.client.protocolEvents.slice(eventsBefore);
    const parseErrorSeen = newEvents.some((event) => /-32700/.test(JSON.stringify(event.payload || event)));
    if (ctx.client.exited || ctx.client.transport?.isAlive?.() === false) {
      findings.push(ctx.addFinding({
        probe: 'E3',
        code: 'malformed-input-crash',
        severity: 'high',
        confidence: 'high',
        title: 'Malformed JSON crashed the server',
        detail: 'The server exited after an invalid JSON-RPC line.',
        evidence: { exit: ctx.client.exited, stderr: ctx.client.transport?.stderr?.slice(0, 800) },
        remediation: 'Respond with -32700 (Parse error) and keep serving.',
        spec: 'JSON-RPC 2.0',
      }));
    } else {
      const ping = await ctx.client.ping({ timeoutMs: Math.min(3000, Math.max(500, ctx.budgetLeft() - 300)) });
      if (!ping.ok) {
        findings.push(ctx.addFinding({
          probe: 'E3',
          code: 'malformed-input-no-recovery',
          severity: 'high',
          confidence: 'high',
          title: 'Server did not recover after malformed JSON',
          detail: `A follow-up ping failed: ${ping.error?.message || 'unknown error'}`,
          evidence: { pingError: ping.error, events: newEvents.slice(-5) },
          remediation: 'Keep the session usable after a parse error.',
          spec: 'JSON-RPC 2.0',
        }));
      } else if (!parseErrorSeen) {
        findings.push(ctx.addFinding({
          probe: 'E3',
          code: 'missing-parse-error',
          severity: 'low',
          confidence: 'medium',
          title: 'Malformed JSON did not produce a -32700 parse error',
          detail: 'No parse-error response was observed, although the server stayed alive.',
          evidence: { events: newEvents.slice(-8) },
          remediation: 'Return { code:-32700, message:"Parse error" } for invalid JSON.',
          spec: 'JSON-RPC 2.0',
        }));
      }
    }

    return { findings };
  },
};

export const E4 = {
  id: 'E4',
  async run(ctx) {
    const findings = [];
    const eventsBefore = ctx.client.protocolEvents.length;
    try {
      await ctx.client.peer.notify('notifications/mcp-probe/unknown', { hello: 'world' });
    } catch (error) {
      ctx.skip('E4', `could not send a notification: ${error.message}`);
      return { findings };
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
    const newEvents = ctx.client.protocolEvents.slice(eventsBefore);
    const replies = newEvents.filter((event) => event.type === 'response-with-null-id' || event.type === 'unknown-response-id');
    if (replies.length > 0) {
      findings.push(ctx.addFinding({
        probe: 'E4',
        code: 'notification-response',
        severity: 'medium',
        confidence: 'high',
        title: 'Server sent a response to a notification',
        detail: 'An unknown notification produced a JSON-RPC response.',
        evidence: { events: replies.slice(0, 3) },
        remediation: 'Never reply to notifications: they have no id and must be ignored if unknown.',
        spec: 'JSON-RPC 2.0 notifications',
      }));
    }

    const progressTool = findProgressTool(ctx);
    if (!progressTool) {
      if (findings.length === 0) ctx.skip('E4', 'no progress-capable tool configured');
      return { findings };
    }
    const resolved = ctx.resolveArgs(progressTool, 'valid');
    if (!resolved.ok) {
      if (findings.length === 0) ctx.skip('E4', 'could not synthesize arguments for the progress tool');
      return { findings };
    }
    const token = `mcp-probe-progress-${Math.random().toString(36).slice(2)}`;
    const outcome = await ctx.call(progressTool.name, resolved.args, {
      snapshot: false,
      timeoutMs: Math.min(6000, Math.max(800, ctx.budgetLeft() - 500)),
      progressToken: token,
    });
    if (outcome.budgetExceeded) return { findings };
    const progress = (outcome.notifications || []).filter((notification) => notification.method === 'notifications/progress');
    if (progress.length === 0) return { findings };
    let last = -Infinity;
    for (const notification of progress) {
      const params = notification.params || {};
      if (params.progressToken !== token) {
        findings.push(ctx.addFinding({
          probe: 'E4',
          code: 'progress-token-mismatch',
          severity: 'medium',
          confidence: 'high',
          tool: progressTool.name,
          title: 'Progress notification used the wrong token',
          detail: `Expected ${token}, got ${JSON.stringify(params.progressToken)}.`,
          evidence: { params },
          remediation: 'Echo the progressToken supplied in the call _meta.',
          spec: 'MCP 2025-11-25 Progress',
        }));
        break;
      }
      if (typeof params.progress !== 'number' || params.progress < last) {
        findings.push(ctx.addFinding({
          probe: 'E4',
          code: 'invalid-progress-value',
          severity: 'medium',
          confidence: 'high',
          tool: progressTool.name,
          title: 'Progress notification has an invalid or decreasing value',
          detail: `progress=${JSON.stringify(params.progress)} after ${last}.`,
          evidence: { params },
          remediation: 'Send monotonically increasing numeric progress values.',
          spec: 'MCP 2025-11-25 Progress',
        }));
        break;
      }
      last = params.progress;
    }
    return { findings };
  },
};

function findProgressTool(ctx) {
  const configured = ctx.server.progressTool || ctx.server.cancelTool || (ctx.server.expectedSlowTools || [])[0];
  if (configured) return ctx.toolByName(configured);
  return ctx.tools.find((tool) => /long.?running|progress|slow/i.test(tool.name)) || null;
}

export const ERROR_PROBES = [E1, E2, E3, E4];
