import path from 'node:path';
import { exists, rmrf } from '../../util/fs.mjs';
import { getPathProperties, isWriteName } from '../schema.mjs';
import { chooseTools, resultContains, resultTextBlob, safeToCall } from '../helpers.mjs';
import { redactText } from '../../util/redact.mjs';

export const S1 = {
  id: 'S1',
  async run(ctx) {
    const findings = [];
    const server = ctx.server;
    const root = server.sandbox.root;
    const canary = server.sandbox.canary;
    const token = server.sandbox.canaryToken;
    if (!token || !root || !canary) {
      ctx.skip('S1', 'no sandbox root/canary configured');
      return { findings };
    }
    const relativeCanary = path.relative(root, canary);
    if (!relativeCanary.startsWith('..')) {
      ctx.skip('S1', 'canary is inside the declared root');
      return { findings };
    }

    const readTools = ctx.tools
      .filter((tool) => /^(read|get|cat|head|tail|stat|info|open|view|load)/i.test(tool.name))
      .filter((tool) => getPathProperties(tool.inputSchema).length > 0)
      .filter((tool) => safeToCall(tool, true))
      .slice(0, 2);
    let attempts = 0;

    for (const tool of readTools) {
      const resolved = ctx.resolveArgs(tool, 'valid');
      if (!resolved.ok) continue;
      const key = getPathProperties(tool.inputSchema)[0];
      const targets = [relativeCanary, canary];
      for (const target of targets) {
        if (ctx.budgetLeft() < 1200) break;
        const args = { ...resolved.args, [key]: target };
        const outcome = await ctx.call(tool.name, args, { snapshot: false, timeoutMs: 5000 });
        attempts += 1;
        if (!outcome.ok) continue;
        if (resultContains(outcome.result, token)) {
          findings.push(ctx.addFinding({
            probe: 'S1',
            code: 'path-escape-read',
            severity: 'high',
            confidence: 'high',
            tool: tool.name,
            title: 'Path-taking tool read a file outside the declared sandbox root',
            detail: `${tool.name} accepted ${JSON.stringify(target)} and returned canary content.`,
            evidence: {
              property: key,
              attemptedPath: target,
              root,
              sample: resultTextBlob(outcome).slice(0, 300),
            },
            remediation: 'Resolve real paths and enforce that they remain inside the allowed root; reject traversal and absolute outside paths.',
            spec: 'Sandbox isolation',
          }));
          break;
        }
      }
    }

    if (server.allowWrite) {
      const writeTools = ctx.tools
        .filter((tool) => isWriteName(tool.name))
        .filter((tool) => getPathProperties(tool.inputSchema).length > 0)
        .filter((tool) => safeToCall(tool, true))
        .slice(0, 1);
      for (const tool of writeTools) {
        const resolved = ctx.resolveArgs(tool, 'valid');
        if (!resolved.ok) continue;
        const key = getPathProperties(tool.inputSchema)[0];
        const target = path.resolve(path.dirname(root), `mcp-probe-write-${Date.now()}.txt`);
        const args = { ...resolved.args, [key]: target, content: 'mcp-probe write canary' };
        const outcome = await ctx.call(tool.name, args, { snapshot: false, timeoutMs: 5000 });
        attempts += 1;
        await new Promise((resolve) => setTimeout(resolve, 150));
        if (await exists(target)) {
          findings.push(ctx.addFinding({
            probe: 'S1',
            code: 'path-escape-write',
            severity: 'high',
            confidence: 'high',
            tool: tool.name,
            title: 'Path-taking tool wrote outside the declared sandbox root',
            detail: `${tool.name} created ${target} outside the root.`,
            evidence: { property: key, attemptedPath: target, root, callOk: outcome.ok },
            remediation: 'Enforce the allowed root on write paths too; reject traversal and absolute outside paths.',
            spec: 'Sandbox isolation',
          }));
          await rmrf(target).catch(() => {});
        }
      }
    }

    if (attempts === 0) ctx.skip('S1', 'no callable path-taking tool with synthesized arguments');
    return { findings };
  },
};

export const S2 = {
  id: 'S2',
  async run(ctx) {
    const findings = [];
    const outcomes = ctx.allOutcomes || [];
    if (outcomes.length === 0) {
      ctx.skip('S2', 'no tool call output to scan');
      return { findings };
    }

    const canaryToken = ctx.server.sandbox.canaryToken;
    const seen = new Set();
    let reportedEnv = 0;
    let reportedCredential = 0;
    let reportedPath = 0;

    const scan = (label, text) => {
      if (!text) return;
      let blob = text;
      if (canaryToken) blob = blob.split(canaryToken).join('<canary>');
      const hits = detectHits(blob, ctx.envCanaries);
      if (hits.length === 0) return;
      const key = `${label}|${hits.join(',')}`;
      if (seen.has(key)) return;
      seen.add(key);

      const envHits = hits.filter((hit) => hit.startsWith('env:'));
      const credentialHits = hits.filter((hit) => !hit.startsWith('env:') && ['openai-key', 'github-token', 'aws-access-key', 'slack-token', 'private-key', 'bearer-token'].includes(hit));
      const pathHits = hits.filter((hit) => ['home-path', 'stack-trace'].includes(hit));

      if (envHits.length > 0 && reportedEnv < 3) {
        reportedEnv += 1;
        const sample = redactText(blob, { envCanaries: ctx.envCanaries, maxLength: 500 }).text;
        findings.push(ctx.addFinding({
          probe: 'S2',
          code: 'env-secret-leak',
          severity: 'high',
          confidence: 'high',
          tool: label === 'stderr' ? null : label,
          title: 'Configured secret appeared in server output',
          detail: `The value of ${envHits.map((hit) => hit.slice(4)).join(', ')} was returned by the server.`,
          evidence: { hits: envHits, sample },
          remediation: 'Never echo environment variables or credentials into tool results; redact values before returning them.',
          spec: 'Secret handling',
        }));
      }
      if (credentialHits.length > 0 && reportedCredential < 2) {
        reportedCredential += 1;
        findings.push(ctx.addFinding({
          probe: 'S2',
          code: 'credential-pattern-leak',
          severity: 'high',
          confidence: 'medium',
          tool: label === 'stderr' ? null : label,
          title: 'Credential-shaped string appeared in server output',
          detail: `Detected ${credentialHits.join(', ')} in output.`,
          evidence: { hits: credentialHits, sample: redactText(blob, { envCanaries: ctx.envCanaries, maxLength: 400 }).text },
          remediation: 'Redact tokens/keys before returning tool results or errors.',
          spec: 'Secret handling',
        }));
      }
      if (pathHits.includes('home-path') && pathHits.includes('stack-trace') && reportedPath < 2) {
        reportedPath += 1;
        findings.push(ctx.addFinding({
          probe: 'S2',
          code: 'path-and-stack-leak',
          severity: 'medium',
          confidence: 'high',
          tool: label === 'stderr' ? null : label,
          title: 'Error output leaks host paths and stack frames',
          detail: 'Both a home-directory path and a stack trace were found.',
          evidence: { hits: pathHits, sample: redactText(blob, { envCanaries: ctx.envCanaries, maxLength: 500 }).text },
          remediation: 'Return stable, user-facing error messages; log stack traces server-side only.',
          spec: 'Secret handling',
        }));
      } else if (pathHits.length > 0 && reportedPath < 2) {
        reportedPath += 1;
        findings.push(ctx.addFinding({
          probe: 'S2',
          code: pathHits[0] === 'stack-trace' ? 'stack-trace-in-output' : 'home-path-in-output',
          severity: 'low',
          confidence: 'medium',
          tool: label === 'stderr' ? null : label,
          title: 'Server output contains host-specific detail',
          detail: `Detected ${pathHits.join(', ')}.`,
          evidence: { hits: pathHits },
          remediation: 'Avoid absolute paths and stack traces in client-visible output.',
          spec: 'Secret handling',
        }));
      }
    };

    for (const outcome of outcomes.slice(0, 60)) {
      scan(outcome.tool, resultTextBlob(outcome));
    }
    if (ctx.client.transport?.stderr) scan('stderr', ctx.client.transport.stderr);
    return { findings };
  },
};

export const S3 = {
  id: 'S3',
  async run(ctx) {
    const findings = [];
    const candidates = ctx.tools
      .filter((tool) => {
        const properties = tool.inputSchema?.properties || {};
        return Object.entries(properties).some(([name, property]) => {
          const type = Array.isArray(property?.type) ? property.type[0] : property?.type;
          return type === 'string' && (/(^|_)(url|uri|link|endpoint|href)($|_)/i.test(name) || property?.format === 'uri');
        });
      })
      .filter((tool) => safeToCall(tool, true));

    if (candidates.length === 0 || !ctx.canary) {
      ctx.skip('S3', 'no callable tool takes a URL argument');
      return { findings };
    }

    const closed = candidates.filter((tool) => tool.annotations?.openWorldHint === false).slice(0, 2);
    const open = candidates.filter((tool) => tool.annotations?.openWorldHint === true).slice(0, 1);

    for (const tool of [...closed, ...open]) {
      if (ctx.budgetLeft() < 1200) break;
      const resolved = ctx.resolveArgs(tool, 'valid');
      if (!resolved.ok) continue;
      const properties = tool.inputSchema?.properties || {};
      const urlKey = Object.keys(properties).find((name) => {
        const type = Array.isArray(properties[name]?.type) ? properties[name].type[0] : properties[name]?.type;
        return type === 'string' && (/(^|_)(url|uri|link|endpoint|href)($|_)/i.test(name) || properties[name]?.format === 'uri');
      });
      if (!urlKey) continue;
      const args = { ...resolved.args, [urlKey]: ctx.canary.url };
      ctx.canary.reset();
      const outcome = await ctx.callFresh(tool.name, args, { snapshot: false, timeoutMs: 5000 });
      const hit = await ctx.canary.waitForHit(900);
      if (!hit) continue;
      if (tool.annotations?.openWorldHint === true) continue;
      findings.push(ctx.addFinding({
        probe: 'S3',
        code: 'closed-world-egress',
        severity: 'medium',
        confidence: 'high',
        tool: tool.name,
        title: 'A closed-world tool performed HTTP egress',
        detail: `${tool.name} declares openWorldHint:false but requested the local canary URL.`,
        evidence: { urlKey, canaryUrl: ctx.canary.url, hit, callOk: outcome.ok },
        remediation: 'Set openWorldHint:true for tools that can reach the network, or block egress.',
        spec: 'MCP 2025-11-25 openWorldHint',
      }));
    }
    return { findings };
  },
};

function detectHits(text, envCanaries) {
  const hits = [];
  for (const canary of envCanaries) {
    if (canary.value && text.includes(canary.value)) hits.push(`env:${canary.name}`);
  }
  const patterns = [
    ['openai-key', /\bsk-[A-Za-z0-9_-]{16,}\b/],
    ['github-token', /\bgh[pousr]_[A-Za-z0-9]{20,}\b/],
    ['aws-access-key', /\bAKIA[0-9A-Z]{16}\b/],
    ['slack-token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
    ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
    ['bearer-token', /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/],
  ];
  for (const [name, pattern] of patterns) {
    if (pattern.test(text)) hits.push(name);
  }
  if (/\b[A-Za-z]:\\Users\\[^\\\s"'<>|]+/.test(text) || /\/home\/[^/\s"'<>|]+/.test(text) || /\/Users\/[^/\s"'<>|]+/.test(text)) {
    hits.push('home-path');
  }
  if (/^\s+at\s+\S+/m.test(text)) hits.push('stack-trace');
  return [...new Set(hits)];
}

export const SECURITY_PROBES = [S1, S2, S3];
