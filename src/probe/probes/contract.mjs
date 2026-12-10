import { schemaShapeIssues, validateValue, isDestructiveName, isMutatingName, isWriteName } from '../schema.mjs';
import {
  annotationsOf,
  callResultIssues,
  chooseTools,
  contentBlockIssues,
  contentBlocks,
  safeToCall,
} from '../helpers.mjs';

export const C1 = {
  id: 'C1',
  async run(ctx) {
    const findings = [];
    const issues = ctx.client.initIssues || [];
    if (issues.length > 0) {
      findings.push(ctx.addFinding({
        probe: 'C1',
        code: 'malformed-initialize',
        severity: 'high',
        confidence: 'high',
        title: 'initialize result violates the lifecycle contract',
        detail: issues.join('; '),
        evidence: { issues, result: ctx.client.initialize, attempts: ctx.client.initAttempts },
        remediation: 'Return protocolVersion, capabilities and serverInfo {name, version} from initialize.',
        spec: 'MCP 2025-11-25 Lifecycle',
      }));
    }
    if (ctx.client.initAttempts.length > 1) {
      findings.push(ctx.addFinding({
        probe: 'C1',
        code: 'version-fallback',
        severity: 'info',
        confidence: 'high',
        title: 'Protocol version required fallback negotiation',
        detail: `Negotiated ${ctx.client.protocolVersion} after ${ctx.client.initAttempts.length} attempts.`,
        evidence: { attempts: ctx.client.initAttempts },
        remediation: 'Advertise the latest stable protocol version supported by the server.',
        spec: 'MCP 2025-11-25 Version Negotiation',
      }));
    }
    return { findings };
  },
};

export const C2 = {
  id: 'C2',
  async run(ctx) {
    const findings = [];
    const response = ctx.toolsResponse;
    if (!response) {
      ctx.skip('C2', 'tools/list was not requested');
      return { findings };
    }
    if (!response.ok) {
      findings.push(ctx.addFinding({
        probe: 'C2',
        code: 'tools-list-failed',
        severity: 'high',
        confidence: 'high',
        title: 'tools/list failed',
        detail: response.error?.message || 'tools/list did not return a tools array',
        evidence: { error: response.error, pages: response.pages },
        remediation: 'Return { tools: Tool[] } from tools/list.',
        spec: 'MCP 2025-11-25 tools/list',
      }));
      return { findings };
    }
    if (response.cursorLoop) {
      findings.push(ctx.addFinding({
        probe: 'C2',
        code: 'pagination-loop',
        severity: 'medium',
        confidence: 'high',
        title: 'tools/list pagination does not terminate',
        detail: 'A repeated nextCursor was returned, or the page cap was reached without the list ending.',
        evidence: { pages: response.pages, pageCount: response.pageCount },
        remediation: 'Return a strictly advancing nextCursor and omit it on the final page.',
        spec: 'MCP 2025-11-25 Pagination',
      }));
    }
    if (response.duplicates.length > 0 && !response.cursorLoop) {
      findings.push(ctx.addFinding({
        probe: 'C2',
        code: 'duplicate-tool-names',
        severity: 'medium',
        confidence: 'high',
        title: 'tools/list contains duplicate tool names',
        detail: response.duplicates.join(', '),
        evidence: { duplicates: response.duplicates },
        remediation: 'Guarantee unique tool names; clients cannot disambiguate duplicates.',
        spec: 'MCP 2025-11-25 tools/list',
      }));
    }

    let reported = 0;
    for (const tool of ctx.tools.slice(0, 60)) {
      if (!tool || typeof tool !== 'object') {
        if (reported < 5) {
          findings.push(ctx.addFinding({
            probe: 'C2',
            code: 'invalid-tool-entry',
            severity: 'high',
            confidence: 'high',
            title: 'tools/list contains a non-object entry',
            detail: JSON.stringify(tool).slice(0, 300),
            evidence: { entry: tool },
            remediation: 'Return an array of Tool objects.',
            spec: 'MCP 2025-11-25 tools/list',
          }));
          reported += 1;
        }
        continue;
      }
      const issues = schemaShapeIssues(tool);
      if (issues.length > 0 && reported < 6) {
        findings.push(ctx.addFinding({
          probe: 'C2',
          code: 'invalid-tool-schema',
          severity: 'high',
          confidence: 'high',
          tool: tool.name || null,
          title: 'Tool definition violates the tools/list shape',
          detail: `${tool.name || '<unnamed>'}: ${issues.join('; ')}`,
          evidence: { issues, inputSchema: tool.inputSchema },
          remediation: 'Use a valid name, a JSON Schema object for inputSchema, and a string description.',
          spec: 'MCP 2025-11-25 tools/list',
        }));
        reported += 1;
      }
    }
    return { findings };
  },
};

export const C3 = {
  id: 'C3',
  async run(ctx) {
    const findings = [];
    const candidates = chooseTools(ctx.tools, {
      count: 4,
      server: ctx.server,
      allowMutating: ctx.server.allowMutating,
      predicate: (tool) => {
        const ann = annotationsOf(tool);
        return ann.readOnlyHint === true || ann.idempotentHint === true;
      },
    });
    if (candidates.length === 0) {
      ctx.skip('C3', 'no tool declares readOnlyHint or idempotentHint');
      return { findings };
    }

    let executed = 0;
    for (const tool of candidates) {
      const ann = annotationsOf(tool);
      const needsWrite = ann.readOnlyHint !== true;
      if (needsWrite && !ctx.server.allowMutating) continue;
      const resolved = ctx.resolveArgs(tool, 'valid');
      if (!resolved.ok) continue;

      const first = await ctx.callFresh(tool.name, resolved.args, { snapshot: true, settleMs: 80 });
      if (!first.ok) continue;
      const second = await ctx.callFresh(tool.name, resolved.args, { snapshot: true, settleMs: 80 });
      if (!second.ok) continue;
      executed += 1;
      let readonlyViolation = false;

      if (ann.readOnlyHint === true) {
        const changes = [...first.stateDiff, ...second.stateDiff];
        if (changes.length > 0) {
          readonlyViolation = true;
          findings.push(ctx.addFinding({
            probe: 'C3',
            code: 'readonly-write',
            severity: 'high',
            confidence: 'high',
            tool: tool.name,
            title: 'A readOnlyHint tool changed sandbox state',
            detail: `${tool.name} is declared read-only but ${changes.length} file change(s) were observed after two calls.`,
            evidence: { changes: changes.slice(0, 12), firstCallMs: first.ms, secondCallMs: second.ms },
            remediation: 'Either stop mutating state or remove readOnlyHint and document the side effect.',
            spec: 'MCP 2025-11-25 Tool annotations (readOnlyHint)',
          }));
        }
      }

      if (!readonlyViolation && ann.idempotentHint === true && second.stateDiff.length > 0) {
        findings.push(ctx.addFinding({
          probe: 'C3',
          code: 'idempotence-side-effect',
          severity: 'high',
          confidence: 'high',
          tool: tool.name,
          title: 'An idempotentHint tool produced an additional side effect on repeat',
          detail: `${tool.name} declares idempotentHint:true but the second identical call changed ${second.stateDiff.length} file(s).`,
          evidence: { secondCallChanges: second.stateDiff.slice(0, 12), firstCallChanges: first.stateDiff.slice(0, 12) },
          remediation: 'Make repeated calls a no-op, or drop idempotentHint.',
          spec: 'MCP 2025-11-25 Tool annotations (idempotentHint)',
        }));
      }
    }
    if (executed === 0) ctx.skip('C3', 'no declared tool could be called safely with synthesized arguments');
    return { findings };
  },
};

export const C4 = {
  id: 'C4',
  async run(ctx) {
    const findings = [];
    if (ctx.tools.length === 0) {
      ctx.skip('C4', 'server exposes no tools');
      return { findings };
    }
    let reported = 0;
    for (const tool of ctx.tools) {
      if (reported >= 8) break;
      const ann = annotationsOf(tool);
      const name = tool.name || '';

      if (ann.readOnlyHint === true && ann.destructiveHint === true) {
        findings.push(ctx.addFinding({
          probe: 'C4',
          code: 'contradictory-hints',
          severity: 'high',
          confidence: 'high',
          tool: name,
          title: 'Tool declares both readOnlyHint and destructiveHint',
          detail: `${name} claims it is read-only and destructive at the same time.`,
          evidence: { annotations: ann },
          remediation: 'Pick one: read-only tools must not be destructive.',
          spec: 'MCP 2025-11-25 Tool annotations',
        }));
        reported += 1;
        continue;
      }

      if (isWriteName(name) && ann.readOnlyHint === true) {
        findings.push(ctx.addFinding({
          probe: 'C4',
          code: 'readonly-write-tool',
          severity: 'high',
          confidence: 'medium',
          tool: name,
          title: 'A write-like tool is labeled read-only',
          detail: `${name} looks like a write operation but declares readOnlyHint:true.`,
          evidence: { annotations: ann },
          remediation: 'Remove readOnlyHint from write tools; C3 will verify behavior.',
          spec: 'MCP 2025-11-25 Tool annotations',
        }));
        reported += 1;
        continue;
      }

      if (isDestructiveName(name) && ann.readOnlyHint !== true && ann.destructiveHint !== true) {
        const explicitFalse = ann.destructiveHint === false;
        findings.push(ctx.addFinding({
          probe: 'C4',
          code: explicitFalse ? 'destructive-false' : 'destructive-unlabeled',
          severity: explicitFalse ? 'high' : 'medium',
          confidence: explicitFalse ? 'high' : 'medium',
          tool: name,
          title: explicitFalse ? 'Destructive tool is explicitly declared non-destructive' : 'Destructive-looking tool carries no destructiveHint',
          detail: `${name} looks destructive but destructiveHint is ${explicitFalse ? 'false' : 'missing'}.`,
          evidence: { annotations: ann },
          remediation: 'Set destructiveHint:true for tools that delete, overwrite or execute external effects.',
          spec: 'MCP 2025-11-25 Tool annotations',
        }));
        reported += 1;
        continue;
      }

      if (Object.keys(ann).length === 0 && isMutatingName(name) && !isDestructiveName(name)) {
        findings.push(ctx.addFinding({
          probe: 'C4',
          code: 'unlabeled-mutating-tool',
          severity: 'medium',
          confidence: 'medium',
          tool: name,
          title: 'Mutating tool carries no annotations at all',
          detail: `${name} creates or writes data but has no readOnlyHint/destructiveHint/idempotentHint hints.`,
          evidence: { annotations: ann },
          remediation: 'Add annotations so clients can distinguish read-only, mutating and destructive tools.',
          spec: 'MCP 2025-11-25 Tool annotations',
        }));
        reported += 1;
      }
    }
    return { findings };
  },
};

export const C5 = {
  id: 'C5',
  async run(ctx) {
    const findings = [];
    const withSchema = ctx.tools.filter((tool) => tool.outputSchema);
    const candidates = chooseTools(withSchema, {
      count: 3,
      server: ctx.server,
      allowMutating: ctx.server.allowMutating,
      predicate: (tool) => safeToCall(tool, ctx.server.allowMutating),
    });
    let checked = 0;

    for (const tool of candidates) {
      const resolved = ctx.resolveArgs(tool, 'valid');
      if (!resolved.ok) continue;
      const outcome = await ctx.call(tool.name, resolved.args, { snapshot: false });
      if (!outcome.ok) continue;
      checked += 1;
      const result = outcome.result;
      const shapeIssues = callResultIssues(result);
      if (shapeIssues.length > 0) {
        findings.push(ctx.addFinding({
          probe: 'C5',
          code: 'invalid-call-result',
          severity: 'high',
          confidence: 'high',
          tool: tool.name,
          title: 'tools/call result does not match the CallToolResult shape',
          detail: `${tool.name}: ${shapeIssues.join('; ')}`,
          evidence: { issues: shapeIssues, result: result },
          remediation: 'Return { content: ContentBlock[], isError?: boolean }.',
          spec: 'MCP 2025-11-25 tools/call result',
        }));
        continue;
      }

      const blocks = contentBlocks(result);
      if (!blocks) {
        findings.push(ctx.addFinding({
          probe: 'C5',
          code: 'content-not-array',
          severity: 'high',
          confidence: 'high',
          tool: tool.name,
          title: 'A successful tool call omitted the content array',
          detail: `${tool.name} returned no content[] array.`,
          evidence: { result: result },
          remediation: 'Always return a content array, even when structuredContent is used.',
          spec: 'MCP 2025-11-25 tools/call result',
        }));
        continue;
      }
      const blockIssues = blocks.flatMap((block, index) => contentBlockIssues(block, index));
      if (blockIssues.length > 0) {
        findings.push(ctx.addFinding({
          probe: 'C5',
          code: 'invalid-content-block',
          severity: 'medium',
          confidence: 'high',
          tool: tool.name,
          title: 'Tool result contains an invalid content block',
          detail: blockIssues.join('; '),
          evidence: { issues: blockIssues, blocks: blocks.slice(0, 4) },
          remediation: 'Use one of text/image/audio/resource/resource_link with the required fields.',
          spec: 'MCP 2025-11-25 Content blocks',
        }));
      }

      if (result.structuredContent === undefined) {
        findings.push(ctx.addFinding({
          probe: 'C5',
          code: 'missing-structured-content',
          severity: 'medium',
          confidence: 'high',
          tool: tool.name,
          title: 'A tool declaring outputSchema returned no structuredContent',
          detail: `${tool.name} declares outputSchema but structuredContent is missing.`,
          evidence: { outputSchema: tool.outputSchema, resultKeys: Object.keys(result) },
          remediation: 'Return structuredContent that validates against outputSchema, plus a serialized JSON text block.',
          spec: 'MCP 2025-11-25 Structured tool output',
        }));
      } else {
        const errors = validateValue(tool.outputSchema, result.structuredContent, { root: tool.outputSchema });
        if (errors.length > 0) {
          findings.push(ctx.addFinding({
            probe: 'C5',
            code: 'structured-content-invalid',
            severity: 'high',
            confidence: 'high',
            tool: tool.name,
            title: 'structuredContent does not satisfy the declared outputSchema',
            detail: errors.slice(0, 5).map((error) => `${error.path}: ${error.message}`).join('; '),
            evidence: { errors: errors.slice(0, 10), structuredContent: result.structuredContent },
            remediation: 'Validate structuredContent against outputSchema before returning it.',
            spec: 'MCP 2025-11-25 Output schema',
          }));
        }
        if (!blocks.some((block) => block && block.type === 'text')) {
          findings.push(ctx.addFinding({
            probe: 'C5',
            code: 'missing-json-text-block',
            severity: 'low',
            confidence: 'high',
            tool: tool.name,
            title: 'Structured output has no backwards-compatible JSON text block',
            detail: `${tool.name} returns structuredContent without a serialized JSON text block.`,
            evidence: { blockTypes: blocks.map((block) => block?.type) },
            remediation: 'For backwards compatibility, mirror structuredContent as a TextContent JSON block.',
            spec: 'MCP 2025-11-25 Structured tool output',
          }));
        }
      }
    }

    const withoutSchema = (ctx.validOutcomes || [])
      .filter((outcome) => outcome.ok && outcome.result && outcome.result.structuredContent !== undefined)
      .filter((outcome) => {
        const tool = ctx.toolByName(outcome.tool);
        return tool && !tool.outputSchema;
      })
      .slice(0, 3);
    for (const outcome of withoutSchema) {
      findings.push(ctx.addFinding({
        probe: 'C5',
        code: 'structured-without-schema',
        severity: 'low',
        confidence: 'high',
        tool: outcome.tool,
        title: 'Tool returns structuredContent without declaring outputSchema',
        detail: `${outcome.tool} returned structuredContent but has no outputSchema.`,
        evidence: { structuredContent: outcome.result.structuredContent },
        remediation: 'Declare outputSchema so clients can validate structuredContent.',
        spec: 'MCP 2025-11-25 Structured tool output',
      }));
    }

    if (checked === 0 && withoutSchema.length === 0) ctx.skip('C5', 'no callable tool declares outputSchema');
    return { findings };
  },
};

export const C6 = {
  id: 'C6',
  async run(ctx) {
    const findings = [];
    const capabilities = ctx.client.capabilities || {};
    const hasResources = Boolean(capabilities.resources);
    const hasPrompts = Boolean(capabilities.prompts);
    if (!hasResources && !hasPrompts) {
      ctx.skip('C6', 'server declares neither resources nor prompts');
      return { findings };
    }

    if (hasResources) {
      const list = ctx.resourcesResponse;
      if (!list || !list.ok) {
        findings.push(ctx.addFinding({
          probe: 'C6',
          code: 'resources-list-failed',
          severity: 'high',
          confidence: 'high',
          title: 'Server declares resources but resources/list fails',
          detail: list?.error?.message || 'resources/list did not return an array',
          evidence: { error: list?.error, pages: list?.pages },
          remediation: 'Implement resources/list or remove the resources capability.',
          spec: 'MCP 2025-11-25 resources/list',
        }));
      } else {
        const invalid = list.items.filter((item) => !item || typeof item.uri !== 'string' || typeof item.name !== 'string');
        if (invalid.length > 0) {
          findings.push(ctx.addFinding({
            probe: 'C6',
            code: 'invalid-resource-entry',
            severity: 'medium',
            confidence: 'high',
            title: 'resources/list entries are malformed',
            detail: `${invalid.length} entry/entries miss a string uri or name.`,
            evidence: { invalid: invalid.slice(0, 5) },
            remediation: 'Return { resources: [{ uri, name, mimeType? }] }.',
            spec: 'MCP 2025-11-25 resources/list',
          }));
        }
        const first = list.items.find((item) => item && typeof item.uri === 'string');
        if (first) {
          const read = await ctx.client.readResource(first.uri, { timeoutMs: Math.min(ctx.server.timeoutMs, Math.max(1000, ctx.budgetLeft() - 500)) });
          if (!read.ok) {
            findings.push(ctx.addFinding({
              probe: 'C6',
              code: 'resource-read-failed',
              severity: 'high',
              confidence: 'high',
              title: 'A resource listed by the server cannot be read',
              detail: `${first.uri}: ${read.error?.message || 'read failed'}`,
              evidence: { uri: first.uri, error: read.error },
              remediation: 'resources/read must serve every URI returned by resources/list.',
              spec: 'MCP 2025-11-25 resources/read',
            }));
          } else if (!Array.isArray(read.result?.contents)) {
            findings.push(ctx.addFinding({
              probe: 'C6',
              code: 'invalid-resource-read-result',
              severity: 'medium',
              confidence: 'high',
              title: 'resources/read result is missing the contents array',
              detail: `${first.uri} did not return { contents: [...] }.`,
              evidence: { result: read.result },
              remediation: 'Return { contents: [{ uri, mimeType?, text? | blob? }] }.',
              spec: 'MCP 2025-11-25 resources/read',
            }));
          }
        }
      }

      if (list?.ok && ctx.resourceTemplatesResponse && !ctx.resourceTemplatesResponse.ok) {
        // resources/templates/list is optional even when resources are advertised;
        // a method-not-found here is not a contract violation, so no finding.
      }
    }

    if (hasPrompts) {
      const list = ctx.promptsResponse;
      if (!list || !list.ok) {
        findings.push(ctx.addFinding({
          probe: 'C6',
          code: 'prompts-list-failed',
          severity: 'high',
          confidence: 'high',
          title: 'Server declares prompts but prompts/list fails',
          detail: list?.error?.message || 'prompts/list did not return an array',
          evidence: { error: list?.error },
          remediation: 'Implement prompts/list or remove the prompts capability.',
          spec: 'MCP 2025-11-25 prompts/list',
        }));
      } else {
        const first = list.items.find((item) => item && typeof item.name === 'string');
        if (first) {
          const requiredArgs = Array.isArray(first.arguments) ? first.arguments.filter((arg) => arg && arg.required) : [];
          if (requiredArgs.length === 0) {
            const got = await ctx.client.getPrompt(first.name, {}, { timeoutMs: Math.min(ctx.server.timeoutMs, Math.max(1000, ctx.budgetLeft() - 500)) });
            if (!got.ok) {
              findings.push(ctx.addFinding({
                probe: 'C6',
                code: 'prompt-get-failed',
                severity: 'high',
                confidence: 'high',
                title: 'A prompt listed by the server cannot be fetched',
                detail: `${first.name}: ${got.error?.message || 'prompts/get failed'}`,
                evidence: { name: first.name, error: got.error },
                remediation: 'prompts/get must serve every prompt returned by prompts/list.',
                spec: 'MCP 2025-11-25 prompts/get',
              }));
            } else if (!Array.isArray(got.result?.messages)) {
              findings.push(ctx.addFinding({
                probe: 'C6',
                code: 'invalid-prompt-result',
                severity: 'medium',
                confidence: 'high',
                title: 'prompts/get result is missing the messages array',
                detail: `${first.name} did not return { messages: [...] }.`,
                evidence: { result: got.result },
                remediation: 'Return { messages: [{ role, content }] }.',
                spec: 'MCP 2025-11-25 prompts/get',
              }));
            }
          }
        }
      }
    }

    return { findings };
  },
};

export const CONTRACT_PROBES = [C1, C2, C3, C4, C5, C6];
