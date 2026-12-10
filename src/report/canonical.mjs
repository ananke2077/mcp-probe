import { sha256 } from '../util/fs.mjs';
import { escapeMarkdownCell } from '../util/escape.mjs';
import { PROBES, CATEGORIES } from '../probe/catalog.mjs';

export const REPORT_SCHEMA_VERSION = '1.0';

const SEVERITY_RANK = { high: 3, medium: 2, low: 1, info: 0 };

export function findingFingerprint(serverId, finding) {
  return sha256(`${serverId}\0${finding.probe}\0${finding.code}\0${finding.tool || ''}\0${finding.instance || ''}`).slice(0, 16);
}

export function buildReportPayload({ servers, config, options, startedAt, finishedAt }) {
  const findings = [];
  for (const server of servers) {
    for (const finding of server.findings) {
      findings.push({ ...finding, server: server.id });
    }
  }
  findings.sort((a, b) => {
    const rank = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (rank !== 0) return rank;
    return `${a.server}.${a.probe}.${a.code}.${a.tool || ''}`.localeCompare(`${b.server}.${b.probe}.${b.code}.${b.tool || ''}`);
  });

  const counts = { high: 0, medium: 0, low: 0, info: 0 };
  const byProbe = {};
  const byCategory = {};
  const byServer = {};
  let behavioralMediumPlus = 0;
  let annotationRiskMediumPlus = 0;
  for (const finding of findings) {
    counts[finding.severity] = (counts[finding.severity] || 0) + 1;
    byProbe[finding.probe] = (byProbe[finding.probe] || 0) + 1;
    byCategory[finding.category] = (byCategory[finding.category] || 0) + 1;
    byServer[finding.server] = (byServer[finding.server] || 0) + 1;
    if (finding.severity === 'high' || finding.severity === 'medium') {
      if (finding.kind === 'annotation-risk') annotationRiskMediumPlus += 1;
      else behavioralMediumPlus += 1;
    }
  }

  const serverSummary = {
    total: servers.length,
    ok: servers.filter((server) => server.status === 'ok').length,
    degraded: servers.filter((server) => server.status === 'degraded').length,
    initFailed: servers.filter((server) => server.status === 'init-failed').length,
    error: servers.filter((server) => server.status === 'error').length,
    timeout: servers.filter((server) => server.status === 'timeout').length,
  };
  const grades = {};
  for (const server of servers) grades[server.grade || 'F'] = (grades[server.grade || 'F'] || 0) + 1;

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    meta: {
      tool: 'mcp-probe',
      version: '0.1.0',
      generatedAt: new Date(finishedAt).toISOString(),
      startedAt: new Date(startedAt).toISOString(),
      durationMs: finishedAt - startedAt,
      node: process.version,
      platform: `${process.platform}-${process.arch}`,
      cwd: process.cwd(),
      configPath: config?.path || null,
      projectRoot: config?.projectRoot || null,
      options: {
        failOn: options.failOn,
        probes: options.probes ? [...options.probes] : null,
        parallel: options.parallel || 1,
        baseline: options.baseline || null,
      },
      tokenEstimate: 'ASCII chars / 4 + one token per non-ASCII code point (approximate)',
    },
    summary: {
      servers: serverSummary,
      findings: {
        ...counts,
        total: findings.length,
        mediumPlus: counts.high + counts.medium,
        behavioralMediumPlus,
        annotationRiskMediumPlus,
      },
      byProbe,
      byCategory,
      byServer,
      grades,
    },
    servers,
    findings,
    probes: PROBES,
    categories: CATEGORIES,
  };
}

export function buildBaseline(payload) {
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    tool: 'mcp-probe',
    servers: payload.servers.map((server) => ({
      id: server.id,
      findings: server.findings
        .map((finding) => ({
          fingerprint: finding.fingerprint,
          probe: finding.probe,
          code: finding.code,
          severity: finding.severity,
          tool: finding.tool || null,
          title: finding.title,
        }))
        .sort((a, b) => a.fingerprint.localeCompare(b.fingerprint)),
    })),
  };
}

export function compareWithBaseline(payload, baseline) {
  if (!baseline) return null;
  const current = new Map();
  for (const server of payload.servers) {
    for (const finding of server.findings) {
      current.set(finding.fingerprint, { ...finding, server: server.id });
    }
  }
  const previous = new Map();
  for (const server of baseline.servers || []) {
    for (const finding of server.findings || []) {
      previous.set(finding.fingerprint, { ...finding, server: server.id });
    }
  }

  const added = [];
  const changed = [];
  for (const [fingerprint, finding] of current) {
    const old = previous.get(fingerprint);
    if (!old) added.push(finding);
    else if (old.severity !== finding.severity) {
      changed.push({ fingerprint, server: finding.server, probe: finding.probe, code: finding.code, tool: finding.tool, from: old.severity, to: finding.severity, title: finding.title });
    }
  }
  const resolved = [];
  for (const [fingerprint, finding] of previous) {
    if (!current.has(fingerprint)) resolved.push({ ...finding, fingerprint });
  }

  added.sort(bySeverityThenId);
  resolved.sort(bySeverityThenId);
  changed.sort((a, b) => `${a.server}.${a.probe}`.localeCompare(`${b.server}.${b.probe}`));

  return {
    comparedTo: baseline.generatedAt || null,
    new: added,
    resolved,
    changed,
    unchanged: current.size - added.length - changed.length,
    summary: {
      newHigh: added.filter((finding) => finding.severity === 'high').length,
      newMedium: added.filter((finding) => finding.severity === 'medium').length,
      newLow: added.filter((finding) => finding.severity === 'low').length,
      resolved: resolved.length,
      changed: changed.length,
    },
  };
}

export function evaluateGate(payload, { failOn = 'high', baseline = null } = {}) {
  const threshold = SEVERITY_RANK[failOn];
  if (!failOn || failOn === 'none' || threshold === undefined) {
    return { failed: false, failOn, findings: [], message: 'gate disabled' };
  }
  const candidates = baseline ? (payload.baselineDiff?.new || []) : payload.findings;
  const failing = candidates.filter((finding) => SEVERITY_RANK[finding.severity] >= threshold);
  return {
    failed: failing.length > 0,
    failOn,
    findings: failing,
    message: baseline
      ? `${failing.length} new finding(s) at or above ${failOn}`
      : `${failing.length} finding(s) at or above ${failOn}`,
  };
}

export function renderSummaryMarkdown(payload) {
  const lines = [];
  const { summary } = payload;
  lines.push('# mcp-probe report');
  lines.push('');
  lines.push(`**Generated:** ${payload.meta.generatedAt} · **Duration:** ${formatMs(payload.meta.durationMs)} · **Config:** \`${payload.meta.configPath || 'n/a'}\``);
  lines.push('');
  lines.push(`**Medium+ split:** ${summary.findings.behavioralMediumPlus} behavioral + ${summary.findings.annotationRiskMediumPlus} annotation risks (out of ${summary.findings.mediumPlus} medium+).`);
  lines.push('');
  lines.push('| Servers | OK | Degraded | Init failed | Error | High | Medium | Low |');
  lines.push('|---|---|---|---|---|---|---|---|');
  lines.push(`| ${summary.servers.total} | ${summary.servers.ok} | ${summary.servers.degraded} | ${summary.servers.initFailed} | ${summary.servers.error} | ${summary.findings.high} | ${summary.findings.medium} | ${summary.findings.low} |`);
  lines.push('');
  lines.push('| Server | Grade | Status | High | Medium | Low | Duration |');
  lines.push('|---|---|---|---|---|---|---|');
  for (const server of payload.servers) {
    const counts = countSeverities(server.findings);
    lines.push(`| ${escapeMarkdownCell(server.id)} | ${server.grade} | ${server.status} | ${counts.high} | ${counts.medium} | ${counts.low} | ${formatMs(server.durationMs)} |`);
  }
  lines.push('');
  if (payload.baselineDiff) {
    const diff = payload.baselineDiff.summary;
    lines.push(`**Baseline diff:** ${diff.newHigh} new high, ${diff.newMedium} new medium, ${diff.resolved} resolved, ${diff.changed} changed.`);
    lines.push('');
  }
  const top = payload.findings.filter((finding) => finding.severity === 'high' || finding.severity === 'medium').slice(0, 12);
  if (top.length > 0) {
    lines.push('## Top findings');
    lines.push('');
    lines.push('| Server | Probe | Tool | Severity | Finding |');
    lines.push('|---|---|---|---|---|');
    for (const finding of top) {
      lines.push(`| ${escapeMarkdownCell(finding.server)} | ${finding.probe} | ${escapeMarkdownCell(finding.tool || '-')} | ${finding.severity} | ${escapeMarkdownCell(finding.title)} |`);
    }
  }
  return `${lines.join('\n')}\n`;
}

export function countSeverities(findings) {
  const counts = { high: 0, medium: 0, low: 0, info: 0 };
  for (const finding of findings) counts[finding.severity] = (counts[finding.severity] || 0) + 1;
  return counts;
}

export function bySeverityThenId(a, b) {
  const rank = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
  if (rank !== 0) return rank;
  return `${a.server}.${a.probe}.${a.code}.${a.tool || ''}`.localeCompare(`${b.server}.${b.probe}.${b.code}.${b.tool || ''}`);
}

export function findFindingById(payload, id) {
  return payload.findings.find((finding) => finding.id === id || finding.fingerprint === id) || null;
}

function formatMs(ms) {
  if (!Number.isFinite(ms)) return 'n/a';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60000).toFixed(1)}m`;
}
