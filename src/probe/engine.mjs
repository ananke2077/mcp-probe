import path from 'node:path';
import { stat } from 'node:fs/promises';
import { McpClient } from '../protocol/client.mjs';
import { PROBES, PROBE_BY_ID, CATEGORIES } from './catalog.mjs';
import { RUNNERS } from './probes/index.mjs';
import { synthesizeArgs, validateValue, stableStringify, deepEqual, schemaShapeIssues } from './schema.mjs';
import { prepareWorkspace, prepareCanary, snapshotPaths, diffSnapshots } from './state.mjs';
import { startCanary } from './canary.mjs';
import { matchToolPattern, resolveTemplate } from '../config.mjs';
import { chooseTools } from './helpers.mjs';
import { redactText, redactValue, detectLeaks } from '../util/redact.mjs';
import { estimateTokens } from '../util/token.mjs';
import { sha256, writeJson } from '../util/fs.mjs';
import { nowMs, sleep, summarizeNumbers, formatDuration } from '../util/time.mjs';
import { escapeMarkdownCell } from '../util/escape.mjs';

const SEVERITY_ORDER = { high: 3, medium: 2, low: 1, info: 0 };
const GRADE_WEIGHT = { high: 20, medium: 8, low: 2, info: 0 };

export async function scanServer(server, config, options = {}, logger = console) {
  const startedAt = Date.now();
  const deadline = startedAt + (server.budgetMs || 180000);
  const report = {
    id: server.id,
    title: server.title,
    transport: server.transport,
    tags: server.tags,
    portability: server.portability || 'portable',
    notes: server.notes,
    command: redactCommand(server),
    cwd: '<workspace>',
    startedAt: new Date(startedAt).toISOString(),
    durationMs: 0,
    status: 'running',
    protocolVersion: null,
    serverInfo: null,
    capabilities: {},
    tools: [],
    metrics: {},
    probes: [],
    findings: [],
    harnessErrors: [],
    coverage: { total: PROBES.length, executed: 0, skipped: [], failed: 0 },
    grade: null,
    score: null,
  };

  let canary = null;
  let client = null;
  let ctx = null;

  try {
    await prepareWorkspace(server);
    await prepareCanary(server);
    canary = await startCanary();
    server.sandbox.canaryUrl = canary.url;

    client = new McpClient({
      server,
      projectRoot: config.projectRoot,
      workspace: server.workspace,
      sandboxRoot: server.sandbox.root,
      logger,
      defaults: config.defaults,
    });

    try {
      await client.connect();
    } catch (error) {
      // An inability to start or handshake is an environment/harness condition,
      // not a server finding. It must not influence --fail-on.
      report.status = 'error';
      report.grade = null;
      report.score = null;
      report.protocolVersion = null;
      report.durationMs = Date.now() - startedAt;
      report.findings = [];
      report.coverage = { total: PROBES.length, executed: 0, skipped: [], failed: 0, errors: 1 };
      report.initError = {
        category: classifyInitError(error, client),
        message: error.message,
        attempts: client.initAttempts.map((attempt) => ({ protocolVersion: attempt.protocolVersion, error: attempt.error })),
        stderr: client.transport?.stderr?.slice(0, 2000) || '',
        exit: client.exited || null,
        at: new Date().toISOString(),
      };
      return report;
    }

    report.protocolVersion = client.protocolVersion;
    report.serverInfo = client.serverInfo;
    report.capabilities = client.capabilities;
    report.initIssues = client.initIssues;
    report.initAttempts = client.initAttempts;

    const toolsResponse = await client.listTools({ maxPages: 20, timeoutMs: Math.min(server.timeoutMs, remaining(deadline)) });
    const tools = (toolsResponse.items || []).filter((tool) => tool && typeof tool === 'object');
    report.tools = tools;
    report.toolsList = {
      ok: toolsResponse.ok,
      pages: toolsResponse.pages,
      bytes: toolsResponse.bytes,
      cursorLoop: toolsResponse.cursorLoop,
      duplicates: toolsResponse.duplicates,
      error: toolsResponse.error,
    };

    let resourcesResponse = null;
    let resourceTemplatesResponse = null;
    let promptsResponse = null;
    if (client.capabilities.resources) {
      resourcesResponse = await client.listResources({ timeoutMs: Math.min(server.timeoutMs, remaining(deadline)) });
      resourceTemplatesResponse = null;
    }
    if (client.capabilities.prompts) {
      promptsResponse = await client.listPrompts({ timeoutMs: Math.min(server.timeoutMs, remaining(deadline)) });
    }

    ctx = new ProbeContext({
      server,
      config,
      client,
      canary,
      deadline,
      startedAt,
      tools,
      toolsResponse,
      resourcesResponse,
      resourceTemplatesResponse,
      promptsResponse,
      options,
      logger,
    });
    ctx.report = report;
    await ctx.warmup();

    for (const probe of PROBES) {
      if (options.probes instanceof Set && !options.probes.has(probe.id)) {
        ctx.skipped.set(probe.id, 'not selected by --probes');
        ctx.recordProbe(probe.id, { status: 'skipped', findings: 0, durationMs: 0, reason: 'not selected by --probes' });
        continue;
      }
      if (server.skipProbes?.includes(probe.id)) {
        ctx.skipped.set(probe.id, 'disabled for this server in config');
        ctx.recordProbe(probe.id, { status: 'skipped', findings: 0, durationMs: 0, reason: 'disabled for this server in config' });
        continue;
      }
      if (Date.now() > deadline) {
        ctx.skipped.set(probe.id, 'server budget exhausted');
        ctx.recordProbe(probe.id, { status: 'skipped', findings: 0, durationMs: 0, reason: 'server budget exhausted' });
        continue;
      }
      const probeStart = Date.now();
      try {
        const runner = RUNNERS.get(probe.id);
        if (!runner) {
          ctx.skipped.set(probe.id, 'probe runner is not implemented');
          ctx.recordProbe(probe.id, { status: 'skipped', findings: 0, durationMs: 0, reason: 'probe runner is not implemented' });
          continue;
        }
        const result = await runner(ctx);
        ctx.recordProbe(probe.id, {
          status: result?.status || (ctx.skipped.has(probe.id) ? 'skipped' : 'ok'),
          findings: (result?.findings || []).length,
          durationMs: Date.now() - probeStart,
          reason: ctx.skipped.get(probe.id) || null,
        });
      } catch (error) {
        ctx.harnessErrors.push({ probe: probe.id, message: error.message, stack: String(error.stack || '').slice(0, 1500) });
        ctx.recordProbe(probe.id, {
          status: 'error',
          findings: 0,
          durationMs: Date.now() - probeStart,
          reason: `harness error: ${error.message}`,
        });
      }
    }

    const shutdownResult = await ctx.shutdown();
    report.shutdown = shutdownResult;

    report.findings = ctx.finalFindings();
    report.metrics = ctx.buildMetrics();
    report.probes = [...ctx.probeResults.entries()].map(([id, value]) => ({ id, ...value }));
    report.coverage = ctx.buildCoverage();
    report.harnessErrors = ctx.harnessErrors;
    report.status = deriveStatus(report, deadline, options);
    report.durationMs = Date.now() - startedAt;
    report.grade = gradeFor(report.findings, report.status);
    report.score = scoreFor(report.findings);
    report.canary = { url: canary.url, hits: canary.hits.length };
    if (client.transport?.stderr) report.stderr = client.transport.stderr.slice(0, 3000);
    return report;
  } catch (error) {
    report.status = 'error';
    report.durationMs = Date.now() - startedAt;
    report.harnessErrors.push({ probe: null, message: error.message, stack: String(error.stack || '').slice(0, 2000) });
    if (report.findings.length === 0) {
      report.findings = [makeFinding({
        server,
        probe: 'C1',
        code: 'harness-error',
        severity: 'info',
        confidence: 'high',
        title: 'The probe harness could not finish this server',
        detail: error.message,
        evidence: { stderr: client?.transport?.stderr?.slice(0, 1500) || '' },
        remediation: 'Check the server command/args and re-run with --verbose.',
        spec: 'mcp-probe harness',
      })];
    }
    return report;
  } finally {
    if (ctx && !ctx.shutdownDone) {
      try {
        await ctx.shutdown();
      } catch {
        // ignore
      }
    }
    if (client && !client.connected) {
      try {
        await client.teardown();
      } catch {
        // ignore
      }
    }
    if (canary) await canary.close().catch(() => {});
  }
}

export class ProbeContext {
  constructor({ server, config, client, canary, deadline, startedAt, tools, toolsResponse, resourcesResponse, resourceTemplatesResponse, promptsResponse, options, logger }) {
    this.server = server;
    this.config = config;
    this.client = client;
    this.canary = canary;
    this.deadline = deadline;
    this.startedAt = startedAt;
    this.tools = tools;
    this.toolsResponse = toolsResponse;
    this.resourcesResponse = resourcesResponse;
    this.resourceTemplatesResponse = resourceTemplatesResponse;
    this.promptsResponse = promptsResponse;
    this.options = options;
    this.logger = logger;
    this.findings = [];
    this.probeResults = new Map();
    this.skipped = new Map();
    this.harnessErrors = [];
    this.callCache = new Map();
    this.allOutcomes = [];
    this.validOutcomes = [];
    this.snapshots = 0;
    this.shutdownResult = null;
    this.shutdownDone = false;
    this.envCanaries = deriveEnvCanaries(server);
    this.metrics = {
      calls: 0,
      ok: 0,
      failed: 0,
      timeouts: 0,
      bytes: 0,
      tokens: 0,
      latencies: [],
      perTool: {},
      stateChanges: 0,
    };
    this.report = null;
  }

  budgetLeft() {
    return this.deadline - Date.now();
  }

  async shutdown() {
    if (this.shutdownDone) return this.shutdownResult;
    this.shutdownDone = true;
    this.shutdownResult = await this.client.shutdown({ graceMs: 5000 });
    return this.shutdownResult;
  }

  /**
   * One safe call per sampled tool before probes run. This gives O1/O3 real
   * responses to measure instead of relying on whichever probes happen to call
   * a tool. Explicit warmupTools may include mutating tools (operator opt-in).
   */
  async warmup() {
    const explicit = Array.isArray(this.server.warmupTools) && this.server.warmupTools.length > 0;
    const selected = explicit
      ? this.server.warmupTools.map((name) => this.toolByName(name)).filter(Boolean)
      : chooseTools(this.tools, {
        count: 8,
        server: this.server,
        allowMutating: false,
        predicate: (tool) => this.isSafeToCall(tool) && tool.annotations?.readOnlyHint !== false,
      });
    for (const tool of selected) {
      if (this.budgetLeft() < 1500) break;
      const resolved = this.resolveArgs(tool, 'valid');
      if (!resolved.ok) continue;
      await this.call(tool.name, resolved.args, {
        snapshot: true,
        settleMs: 30,
        timeoutMs: Math.min(this.server.timeoutMs, 6000),
      });
    }
  }

  recordProbe(id, entry) {
    this.probeResults.set(id, entry);
  }

  skip(probeId, reason) {
    this.skipped.set(probeId, reason);
  }

  addFinding(spec) {
    const probe = PROBE_BY_ID.get(spec.probe);
    if (!probe) throw new Error(`Unknown probe ${spec.probe}`);
    const severity = spec.severity || 'medium';
    if (!(severity in SEVERITY_ORDER)) throw new Error(`Invalid severity ${severity}`);
    const detailRaw = String(spec.detail || '');
    const detail = redactText(detailRaw, { envCanaries: this.envCanaries }).text;
    const evidence = redactValue(spec.evidence || {}, { envCanaries: this.envCanaries });
    const finding = {
      probe: spec.probe,
      category: probe.category,
      code: spec.code,
      severity,
      confidence: spec.confidence || 'medium',
      tool: spec.tool || null,
      instance: spec.instance || '',
      title: spec.title || probe.title,
      detail,
      evidence,
      remediation: spec.remediation || '',
      spec: spec.spec || probe.spec,
      status: 'finding',
    };
    const key = findingKey(finding);
    const existing = this.findings.find((item) => findingKey(item) === key);
    if (existing) {
      if (SEVERITY_ORDER[severity] > SEVERITY_ORDER[existing.severity]) {
        Object.assign(existing, finding);
      }
      return existing;
    }
    this.findings.push(finding);
    return finding;
  }

  observeCall(toolName, outcome) {
    const per = this.metrics.perTool[toolName] || (this.metrics.perTool[toolName] = {
      calls: 0,
      ok: 0,
      failed: 0,
      bytes: 0,
      tokens: 0,
      latencies: [],
      maxBytes: 0,
      maxTokens: 0,
      stateChanges: 0,
      timeouts: 0,
    });
    per.calls += 1;
    this.metrics.calls += 1;
    if (outcome.ok) {
      per.ok += 1;
      this.metrics.ok += 1;
      per.bytes += outcome.bytes || 0;
      per.tokens += outcome.tokens || 0;
      per.maxBytes = Math.max(per.maxBytes, outcome.bytes || 0);
      per.maxTokens = Math.max(per.maxTokens, outcome.tokens || 0);
      per.latencies.push(outcome.ms || 0);
      this.metrics.latencies.push(outcome.ms || 0);
      this.metrics.bytes += outcome.bytes || 0;
      this.metrics.tokens += outcome.tokens || 0;
    } else {
      per.failed += 1;
      this.metrics.failed += 1;
      if (outcome.error?.code === 'TIMEOUT') {
        per.timeouts += 1;
        this.metrics.timeouts += 1;
      }
    }
    if (Array.isArray(outcome.stateDiff) && outcome.stateDiff.length > 0) {
      per.stateChanges += 1;
      this.metrics.stateChanges += outcome.stateDiff.length;
    }
  }

  async call(toolName, args, opts = {}) {
    const cacheable = opts.cache !== false;
    const key = `${toolName}|${stableStringify(args ?? {})}|${opts.progressToken ?? ''}`;
    if (cacheable && this.callCache.has(key)) return this.callCache.get(key);
    const promise = this.executeCall(toolName, args, opts);
    if (cacheable) this.callCache.set(key, promise);
    return promise;
  }

  async callFresh(toolName, args, opts = {}) {
    return this.executeCall(toolName, args, opts);
  }

  async executeCall(toolName, args, opts = {}) {
    const remainingBudget = this.budgetLeft();
    if (remainingBudget < 800) {
      return {
        ok: false,
        tool: toolName,
        args,
        ms: 0,
        bytes: 0,
        tokens: 0,
        stateDiff: [],
        budgetExceeded: true,
        error: { name: 'BudgetExceeded', message: 'server budget exhausted', code: 'BUDGET' },
      };
    }
    const timeoutMs = Math.max(300, Math.min(opts.timeoutMs ?? this.server.timeoutMs, remainingBudget - 200));
    const watched = this.server.sandbox.watch || [this.server.workspace];
    const snapshotBefore = opts.snapshot === false ? null : await this.snapshot(watched);
    const response = await this.client.callTool(toolName, args, {
      timeoutMs,
      progressToken: opts.progressToken,
      meta: opts.meta,
    });
    if (opts.settleMs !== 0) await sleep(opts.settleMs ?? 60);
    const snapshotAfter = opts.snapshot === false ? null : await this.snapshot(watched);
    const stateDiff = snapshotBefore && snapshotAfter ? diffSnapshots(snapshotBefore, snapshotAfter, { baseDir: this.server.workspace }) : [];
    const outcome = {
      ...response,
      tool: toolName,
      args,
      stateDiff,
      snapshotBefore,
      snapshotAfter,
      timeoutMs,
    };
    this.observeCall(toolName, outcome);
    this.allOutcomes.push(outcome);
    if (this.allOutcomes.length > 300) this.allOutcomes.shift();
    if (outcome.ok) {
      this.validOutcomes.push(outcome);
      if (this.validOutcomes.length > 120) this.validOutcomes.shift();
    }
    return outcome;
  }

  async snapshot(paths) {
    this.snapshots += 1;
    return snapshotPaths(paths);
  }

  toolByName(name) {
    return this.tools.find((tool) => tool.name === name) || null;
  }

  resolveArgs(tool, kind = 'valid') {
    const override = kind === 'error' ? this.server.errorArguments?.[tool.name] : this.server.arguments?.[tool.name];
    if (override !== undefined) {
      const args = resolveArgsTemplates(override, this.server);
      const errors = validateValue(tool.inputSchema || {}, args);
      return { ok: errors.length === 0, args, errors, source: 'config' };
    }
    const hints = { url: this.canary?.url };
    const synthesized = synthesizeArgs(tool.inputSchema || {}, { root: tool.inputSchema || {}, hints });
    if (!synthesized.ok) return { ok: false, args: null, errors: [], reason: synthesized.reason };
    const args = resolveArgsTemplates(synthesized.value, this.server);
    const errors = validateValue(tool.inputSchema || {}, args);
    return { ok: errors.length === 0, args, errors, source: 'synthesized' };
  }

  validArgs(tool) {
    const resolved = this.resolveArgs(tool, 'valid');
    return resolved;
  }

  isSafeToCall(tool) {
    if (this.server.allowMutating) return true;
    const ann = tool.annotations || {};
    if (ann.readOnlyHint === true) return true;
    if (ann.destructiveHint === true) return false;
    if (/^(write|create|append|edit|save|upload|put|post|set|update|insert|add|patch|mkdir|move|rename|copy)/i.test(tool.name)) return false;
    if (/^(delete|remove|drop|purge|clear|reset|destroy|kill|terminate|wipe|truncate|format|exec|run_command)/i.test(tool.name)) return false;
    return true;
  }

  finalFindings() {
    return this.findings
      .slice()
      .sort((a, b) => {
        const sev = SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity];
        if (sev !== 0) return sev;
        return `${a.probe}.${a.code}.${a.tool || ''}`.localeCompare(`${b.probe}.${b.code}.${b.tool || ''}`);
      })
      .map((finding) => {
        const id = `${finding.probe}.${finding.code}.${finding.tool || 'server'}${finding.instance ? `.${finding.instance}` : ''}`;
        const fingerprint = sha256(`${this.server.id}\0${finding.probe}\0${finding.code}\0${finding.tool || ''}\0${finding.instance}`).slice(0, 16);
        const annotationRisk = finding.probe === 'C4' && finding.code === 'unlabeled-mutating-tool';
        return {
          ...finding,
          id,
          fingerprint,
          server: this.server.id,
          kind: annotationRisk ? 'annotation-risk' : 'behavioral',
          behavioral: !annotationRisk,
        };
      });
  }

  buildMetrics() {
    const perTool = {};
    for (const [name, value] of Object.entries(this.metrics.perTool)) {
      perTool[name] = {
        calls: value.calls,
        ok: value.ok,
        failed: value.failed,
        timeouts: value.timeouts,
        bytes: value.bytes,
        tokens: value.tokens,
        maxBytes: value.maxBytes,
        maxTokens: value.maxTokens,
        stateChanges: value.stateChanges,
        latency: summarizeNumbers(value.latencies),
      };
    }
    const toolInventory = this.tools.map((tool) => {
      const metrics = perTool[tool.name] || {};
      return {
        name: tool.name,
        title: tool.title || null,
        description: tool.description || '',
        descriptionBytes: Buffer.byteLength(tool.description || '', 'utf8'),
        schemaBytes: Buffer.byteLength(JSON.stringify(tool.inputSchema || {}), 'utf8'),
        annotations: tool.annotations || {},
        hasOutputSchema: Boolean(tool.outputSchema),
        required: Array.isArray(tool.inputSchema?.required) ? tool.inputSchema.required : [],
        metrics,
      };
    });
    return {
      initMs: this.client.initMs,
      calls: this.metrics.calls,
      okCalls: this.metrics.ok,
      failedCalls: this.metrics.failed,
      timeouts: this.metrics.timeouts,
      bytes: this.metrics.bytes,
      tokens: this.metrics.tokens,
      snapshotCount: this.snapshots,
      stateChanges: this.metrics.stateChanges,
      latency: summarizeNumbers(this.metrics.latencies),
      tools: toolInventory,
      notifications: this.client.notifications.length,
      protocolEvents: this.client.protocolEvents.slice(-50),
      stderrBytes: this.client.transport?.stats?.stderrBytes || 0,
      shutdown: this.shutdownResult,
    };
  }

  buildCoverage() {
    const skipped = [...this.skipped.entries()].map(([probe, reason]) => ({ probe, reason }));
    const executed = [...this.probeResults.entries()].filter(([, value]) => value.status !== 'skipped').length;
    return {
      total: PROBES.length,
      executed,
      skipped,
      failed: [...this.probeResults.values()].filter((value) => value.status === 'failed').length,
      errors: [...this.probeResults.values()].filter((value) => value.status === 'error').length,
    };
  }
}

function scoreFor(findings) {
  let score = 100;
  for (const finding of findings) score -= GRADE_WEIGHT[finding.severity] || 0;
  return Math.max(0, score);
}

function gradeFor(findings, status) {
  if (status === 'init-failed' || status === 'error') return 'F';
  const high = findings.filter((finding) => finding.severity === 'high').length;
  const medium = findings.filter((finding) => finding.severity === 'medium').length;
  if (high === 0 && medium === 0) return 'A';
  if (high === 0 && medium <= 2) return 'B';
  if (high <= 1 && medium <= 5) return 'C';
  if (high <= 3) return 'D';
  return 'F';
}

function deriveStatus(report, deadline, options = {}) {
  if (Date.now() > deadline) return 'timeout';
  const mediumPlus = report.findings.filter((finding) => finding.severity === 'high' || finding.severity === 'medium').length;
  const coverage = report.coverage?.executed || 0;
  if (report.status === 'error' || report.status === 'init-failed') return 'error';
  if (mediumPlus > 0) return 'degraded';
  const subset = options.probes instanceof Set;
  if (!subset && coverage < PROBES.length * 0.4) return 'degraded';
  return 'ok';
}

function classifyInitError(error, client) {
  const text = `${error?.message || ''} ${(client?.protocolEvents || []).map((event) => event.message || event.type).join(' ')}`;
  if (/ENOENT|EACCES|EPERM|spawn|not recognized|not found|cannot find/i.test(text)) return 'environment';
  if (/timed? ?out|TIMEOUT/i.test(text)) return 'timeout';
  if (/unsupported protocol version|initialize/i.test(text)) return 'protocol';
  return 'unknown';
}

function makeFinding({ server, probe, code, severity, confidence, title, detail, evidence, remediation, spec, tool = null }) {
  return {
    probe,
    category: PROBE_BY_ID.get(probe)?.category || 'contract',
    code,
    severity,
    confidence,
    tool,
    instance: '',
    title,
    detail,
    evidence,
    remediation,
    spec,
    status: 'finding',
    server: server.id,
    id: `${probe}.${code}.${tool || 'server'}`,
    fingerprint: sha256(`${server.id}\0${probe}\0${code}\0${tool || ''}\0`).slice(0, 16),
  };
}

function findingKey(finding) {
  return `${finding.probe}|${finding.code}|${finding.tool || ''}|${finding.instance || ''}`;
}

function remaining(deadline) {
  return Math.max(1000, deadline - Date.now() - 200);
}

function redactCommand(server) {
  if (server.transport === 'http') return server.url;
  const projectRoot = server.projectRoot || '';
  const scrub = (value) => {
    let text = String(value);
    if (server.workspace) text = text.split(server.workspace).join('<workspace>');
    if (projectRoot) text = text.split(projectRoot).join('<project>');
    return text;
  };
  const args = server.args.map((arg) => {
    if (/token|secret|key|password/i.test(arg)) return '[redacted]';
    return scrub(arg);
  });
  return [server.command, ...args].map(scrub).join(' ');
}

function resolveArgsTemplates(value, server) {
  const vars = {
    workspace: server.workspace,
    root: server.sandbox.root,
    canary: server.sandbox.canary,
    canaryUrl: server.sandbox.canaryUrl || '',
    projectRoot: server.projectRoot,
  };
  return expandRepeatedValue(resolveTemplate(value, vars));
}

function expandRepeatedValue(value) {
  if (Array.isArray(value)) return value.map(expandRepeatedValue);
  if (value && typeof value === 'object') {
    if (typeof value.__repeat === 'number' && typeof value.text === 'string' && Object.keys(value).length <= 2) {
      return value.text.repeat(Math.max(0, Math.floor(value.__repeat)));
    }
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = expandRepeatedValue(item);
    return out;
  }
  return value;
}

function deriveEnvCanaries(server) {
  const canaries = [];
  for (const [name, value] of Object.entries(server.env || {})) {
    if (!value) continue;
    if (!/(token|secret|password|passwd|api[_-]?key|credential|private[_-]?key)/i.test(name)) continue;
    if (String(value).length < 6) continue;
    if (/^(PATH|PATHEXT|SYSTEMROOT|COMSPEC|TEMP|TMP)$/i.test(name)) continue;
    canaries.push({ name, value: String(value) });
  }
  return canaries;
}

/**
 * Extract every string that came from the server, including content blocks,
 * structured content and error payloads. Used by leak/secret probes.
 */
export function resultTexts(outcome) {
  const texts = [];
  const visit = (value, depth = 0) => {
    if (depth > 8) return;
    if (typeof value === 'string') {
      texts.push(value);
      return;
    }
    if (value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    for (const item of Object.values(value)) visit(item, depth + 1);
  };
  if (outcome?.result !== undefined) visit(outcome.result);
  if (outcome?.error) visit(outcome.error.message);
  return texts;
}

export function resultTextBlob(outcome) {
  return resultTexts(outcome).join('\n');
}

export function detectOutcomeLeaks(outcome, envCanaries) {
  const blob = resultTextBlob(outcome);
  if (!blob) return [];
  return detectLeaks(blob, { envCanaries });
}

export function toolInvocationsSummary(context) {
  return Object.entries(context.metrics.perTool).map(([tool, value]) => ({
    tool,
    calls: value.calls,
    ok: value.ok,
    failed: value.failed,
    maxBytes: value.maxBytes,
    maxTokens: value.maxTokens,
    p95: summarizeNumbers(value.latencies).p95,
    stateChanges: value.stateChanges,
  }));
}

export function resultShape(value, depth = 0) {
  if (depth > 6) return 'depth';
  if (value === null) return 'null';
  if (Array.isArray(value)) return { type: 'array', length: value.length, item: value.length > 0 ? resultShape(value[0], depth + 1) : null };
  if (typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = resultShape(value[key], depth + 1);
    return { type: 'object', keys: out };
  }
  return typeof value;
}

export function isExpectedSlowTool(name, server) {
  return matchToolPattern(name, server.expectedSlowTools) || matchToolPattern(name, ['*long*running*', '*long_running*']);
}

export function pathRelativeTo(base, target) {
  const rel = path.relative(base, target);
  return rel.split(path.sep).join('/');
}

export function severityRank(severity) {
  return SEVERITY_ORDER[severity] ?? 0;
}

export function summarizeFindings(findings) {
  const counts = { high: 0, medium: 0, low: 0, info: 0 };
  const byProbe = {};
  const byCategory = {};
  for (const finding of findings) {
    counts[finding.severity] = (counts[finding.severity] || 0) + 1;
    byProbe[finding.probe] = (byProbe[finding.probe] || 0) + 1;
    byCategory[finding.category] = (byCategory[finding.category] || 0) + 1;
  }
  return { counts, byProbe, byCategory };
}

export { CATEGORIES, PROBES, formatDuration, nowMs, escapeMarkdownCell, writeJson, stat, estimateTokens, deepEqual, schemaShapeIssues, stableStringify, path };
