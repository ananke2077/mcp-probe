import path from 'node:path';
import { loadConfig, ConfigError } from '../config.mjs';
import { scanServer } from '../probe/engine.mjs';
import { selectionFromOption, PROBE_IDS } from '../probe/catalog.mjs';
import { buildReportPayload, buildBaseline, compareWithBaseline, evaluateGate, renderSummaryMarkdown } from '../report/canonical.mjs';
import { buildSarif } from '../report/sarif.mjs';
import { renderHtml } from '../report/html.mjs';
import { ensureDir, readJson, writeJson, writeText } from '../util/fs.mjs';
import { flagList, flagNumber } from './args.mjs';
import { formatDuration } from '../util/time.mjs';

const VALID_FAIL_ON = new Set(['high', 'medium', 'low', 'none']);
const VALID_FORMATS = new Set(['json', 'html', 'sarif']);

export async function runScan(flags, { logger = defaultLogger, cwd = process.cwd() } = {}) {
  if (flags.quiet) logger = { info: () => {}, error: () => {}, debug: () => {} };
  if (!flags.config) throw new ConfigError('scan requires --config <servers.json>');
  const failOn = String(flags['fail-on'] || 'high').toLowerCase();
  if (!VALID_FAIL_ON.has(failOn)) throw new ConfigError(`--fail-on must be one of ${[...VALID_FAIL_ON].join(', ')}`);
  const formats = (flagList(flags, 'format') || ['json', 'html']).map((item) => item.toLowerCase());
  for (const format of formats) {
    if (!VALID_FORMATS.has(format)) throw new ConfigError(`Unsupported --format ${format}`);
  }

  const defaultsOverrides = {};
  const timeout = flagNumber(flags, 'timeout');
  const budget = flagNumber(flags, 'budget');
  const maxTools = flagNumber(flags, 'max-tools');
  if (timeout !== null) defaultsOverrides.timeoutMs = timeout;
  if (budget !== null) defaultsOverrides.budgetMs = budget;
  if (maxTools !== null) defaultsOverrides.maxTools = maxTools;

  const config = await loadConfig(flags.config, { cwd, overrides: { defaults: defaultsOverrides } });
  const requestedIds = flagList(flags, 'server');
  let servers = config.servers;
  if (requestedIds && requestedIds.length > 0) {
    const unknown = requestedIds.filter((id) => !servers.some((server) => server.id === id));
    if (unknown.length > 0) throw new ConfigError(`Unknown server id(s): ${unknown.join(', ')}`);
    servers = servers.filter((server) => requestedIds.includes(server.id));
  }
  if (servers.length === 0) throw new ConfigError('No servers selected');

  for (const server of servers) {
    if (timeout !== null) server.timeoutMs = timeout;
    if (budget !== null) server.budgetMs = budget;
    if (maxTools !== null) server.maxTools = maxTools;
    if (flags['allow-mutating']) server.allowMutating = true;
    if (flags['allow-write']) server.allowWrite = true;
  }

  const probesFlag = flagList(flags, 'probes');
  const probes = probesFlag ? selectionFromOption(probesFlag.join(',')) : null;
  const parallel = Math.max(1, Math.min(8, flagNumber(flags, 'parallel') || 1));
  const outDir = path.resolve(cwd, flags.out || 'mcp-probe-report');
  await ensureDir(outDir);

  const baselinePath = flags.baseline ? path.resolve(cwd, String(flags.baseline)) : null;
  let baseline = null;
  if (baselinePath) {
    try {
      baseline = await readJson(baselinePath);
    } catch (error) {
      throw new ConfigError(`Could not load baseline ${baselinePath}: ${error.message}`);
    }
  }

  const startedAt = Date.now();
  logger.info(`mcp-probe scanning ${servers.length} server(s) with probes ${probes ? [...probes].join(',') : PROBE_IDS.join(',')}`);
  logger.info(`config: ${config.path}`);
  logger.info(`output: ${outDir}`);

  const reports = [];
  let index = 0;
  const runOne = async (server) => {
    const position = ++index;
    logger.info(`[${position}/${servers.length}] ${server.id} ...`);
    const report = await scanServer(server, config, { probes, parallel, logger, failOn }, logger);
    const counts = countFindings(report.findings);
    logger.info(
      `[${position}/${servers.length}] ${server.id} ${report.status} grade=${report.grade || '-'} ` +
      `high=${counts.high} medium=${counts.medium} low=${counts.low} ${formatDuration(report.durationMs)}`,
    );
    return report;
  };

  if (parallel === 1) {
    for (const server of servers) reports.push(await runOne(server));
  } else {
    let cursor = 0;
    const workers = Array.from({ length: Math.min(parallel, servers.length) }, async () => {
      while (cursor < servers.length) {
        const current = servers[cursor++];
        reports.push(await runOne(current));
      }
    });
    await Promise.all(workers);
  }

  const finishedAt = Date.now();
  const payload = buildReportPayload({
    servers: reports,
    config,
    options: { failOn, probes, parallel, baseline: baselinePath },
    startedAt,
    finishedAt,
  });
  if (baseline) payload.baselineDiff = compareWithBaseline(payload, baseline);

  const files = [];
  const writeFormat = async (format) => {
    if (format === 'json') {
      const file = path.join(outDir, 'report.json');
      await writeJson(file, payload);
      files.push(file);
    } else if (format === 'html') {
      const file = path.join(outDir, 'report.html');
      await writeText(file, renderHtml(payload));
      files.push(file);
    } else if (format === 'sarif') {
      const file = path.join(outDir, 'report.sarif');
      await writeJson(file, buildSarif(payload));
      files.push(file);
    }
  };
  for (const format of formats) await writeFormat(format);

  const summaryFile = path.join(outDir, 'summary.md');
  await writeText(summaryFile, renderSummaryMarkdown(payload));
  files.push(summaryFile);

  if (flags['update-baseline']) {
    const target = baselinePath || path.join(outDir, 'baseline.json');
    await writeJson(target, buildBaseline(payload));
    files.push(target);
    logger.info(`baseline updated: ${target}`);
  }

  const gate = evaluateGate(payload, { failOn, baseline });
  const initErrors = payload.servers.filter((server) => server.status === 'error');
  printSummary(payload, gate, outDir, logger, initErrors);
  let exitCode = 0;
  if (gate.failed) exitCode = 1;
  else if (initErrors.length > 0 && flags['strict-init']) exitCode = 2;
  return { payload, files, gate, initErrors, exitCode };
}

function countFindings(findings) {
  const counts = { high: 0, medium: 0, low: 0, info: 0 };
  for (const finding of findings) counts[finding.severity] = (counts[finding.severity] || 0) + 1;
  return counts;
}

function printSummary(payload, gate, outDir, logger, initErrors = []) {
  const { summary } = payload;
  logger.info('');
  logger.info('summary');
  logger.info(`  servers: ${summary.servers.total} (ok ${summary.servers.ok}, degraded ${summary.servers.degraded}, error ${summary.servers.error})`);
  logger.info(`  findings: ${summary.findings.high} high, ${summary.findings.medium} medium, ${summary.findings.low} low (${summary.findings.total} total)`);
  logger.info(`  medium+ split: ${summary.findings.behavioralMediumPlus} behavioral + ${summary.findings.annotationRiskMediumPlus} annotation risks`);
  if (initErrors.length > 0) {
    logger.error(`  init errors: ${initErrors.length} server(s) could not be started (not counted as findings; use --strict-init to exit 2)`);
    for (const server of initErrors.slice(0, 5)) {
      logger.error(`    - ${server.id}: ${server.initError?.message || 'unknown error'}`);
    }
  }
  const top = payload.findings.filter((finding) => finding.severity === 'high' || finding.severity === 'medium').slice(0, 12);
  for (const finding of top) {
    logger.info(`  - [${finding.severity}] ${finding.server}/${finding.tool || '-'} ${finding.probe}.${finding.code}: ${finding.title}`);
  }
  if (payload.baselineDiff) {
    const diff = payload.baselineDiff.summary;
    logger.info(`  baseline: ${diff.newHigh} new high, ${diff.newMedium} new medium, ${diff.resolved} resolved, ${diff.changed} changed`);
  }
  logger.info(`  report: ${path.join(outDir, 'report.html')}`);
  if (gate.failed) {
    logger.error(`gate failed (fail-on ${gate.failOn}): ${gate.message}`);
  } else {
    logger.info(`gate passed (fail-on ${gate.failOn})`);
  }
}

const defaultLogger = {
  info: (...args) => console.log(...args),
  error: (...args) => console.error(...args),
  debug: () => {},
};
