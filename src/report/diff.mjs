import { compareWithBaseline } from './canonical.mjs';
import { escapeMarkdownCell } from '../util/escape.mjs';

export function diffPayloads(previousReport, currentReport) {
  const baseline = {
    generatedAt: previousReport?.meta?.generatedAt || null,
    servers: (previousReport?.servers || []).map((server) => ({
      id: server.id,
      findings: (server.findings || []).map((finding) => ({
        fingerprint: finding.fingerprint,
        probe: finding.probe,
        code: finding.code,
        severity: finding.severity,
        tool: finding.tool || null,
        title: finding.title,
      })),
    })),
  };
  return compareWithBaseline(currentReport, baseline);
}

export function renderDiffText(diff) {
  const lines = [];
  if (!diff) return 'No baseline comparison available.\n';
  const { summary } = diff;
  lines.push(`Baseline: ${diff.comparedTo || 'unknown'}`);
  lines.push(`New: ${summary.newHigh} high, ${summary.newMedium} medium, ${summary.newLow} low · Resolved: ${summary.resolved} · Changed: ${summary.changed} · Unchanged: ${diff.unchanged}`);
  lines.push('');
  if (diff.new.length === 0 && diff.resolved.length === 0 && diff.changed.length === 0) {
    lines.push('No changes.');
    return `${lines.join('\n')}\n`;
  }
  for (const finding of diff.new) {
    lines.push(`+ NEW [${finding.severity}] ${finding.server}/${finding.tool || '-'} ${finding.probe}.${finding.code} — ${finding.title}`);
  }
  for (const finding of diff.resolved) {
    lines.push(`- RESOLVED [${finding.severity}] ${finding.server}/${finding.tool || '-'} ${finding.probe}.${finding.code} — ${finding.title}`);
  }
  for (const change of diff.changed) {
    lines.push(`~ CHANGED [${change.from} -> ${change.to}] ${change.server}/${change.tool || '-'} ${change.probe}.${change.code}`);
  }
  return `${lines.join('\n')}\n`;
}

export function renderDiffMarkdown(diff) {
  const lines = [];
  if (!diff) return 'No baseline comparison available.\n';
  const { summary } = diff;
  lines.push(`**Baseline diff:** ${summary.newHigh} new high, ${summary.newMedium} new medium, ${summary.newLow} new low · ${summary.resolved} resolved · ${summary.changed} changed`);
  lines.push('');
  lines.push('| Change | Severity | Server | Tool | Probe | Finding |');
  lines.push('|---|---|---|---|---|---|');
  for (const finding of diff.new) {
    lines.push(`| NEW | ${finding.severity} | ${escapeMarkdownCell(finding.server)} | ${escapeMarkdownCell(finding.tool || '-')} | ${finding.probe}.${finding.code} | ${escapeMarkdownCell(finding.title)} |`);
  }
  for (const finding of diff.resolved) {
    lines.push(`| RESOLVED | ${finding.severity} | ${escapeMarkdownCell(finding.server)} | ${escapeMarkdownCell(finding.tool || '-')} | ${finding.probe}.${finding.code} | ${escapeMarkdownCell(finding.title)} |`);
  }
  for (const change of diff.changed) {
    lines.push(`| CHANGED | ${change.from} → ${change.to} | ${escapeMarkdownCell(change.server)} | ${escapeMarkdownCell(change.tool || '-')} | ${change.probe}.${change.code} | ${escapeMarkdownCell(change.title || '')} |`);
  }
  return `${lines.join('\n')}\n`;
}
