import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, writeJson, writeText, ensureDir } from '../util/fs.mjs';
import { runScan } from './scan.mjs';
import { escapeMarkdownCell } from '../util/escape.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(HERE, '..', '..');

export async function runBench(flags) {
  const corpusPath = path.resolve(PROJECT_ROOT, flags.corpus || 'fixtures/corpus.json');
  const corpus = await readJson(corpusPath);
  if (!Array.isArray(corpus.servers) || corpus.servers.length === 0) throw new Error(`No servers in ${corpusPath}`);

  const workDir = path.join(PROJECT_ROOT, 'bench', '.tmp');
  await ensureDir(workDir);
  const configPath = path.join(workDir, 'corpus.config.json');
  const config = buildCorpusConfig(corpus);
  await writeJson(configPath, config);

  const outDir = path.join(PROJECT_ROOT, 'bench', '.tmp', 'report');
  const logger = { info: () => {}, error: (...args) => console.error(...args), debug: () => {} };
  const scanResult = await runScan({
    config: configPath,
    out: outDir,
    format: 'json',
    'fail-on': 'none',
    quiet: true,
  }, { logger });

  const payload = scanResult.payload;
  const comparison = compareCorpus(payload, corpus);
  const assertions = evaluateAssertions(payload, comparison);
  const results = {
    generatedAt: new Date().toISOString(),
    corpusPath,
    configPath,
    reportPath: path.join(outDir, 'report.json'),
    summary: comparison.summary,
    perServer: comparison.perServer,
    perProbe: comparison.perProbe,
    falsePositives: comparison.falsePositives,
    falseNegatives: comparison.falseNegatives,
    assertions,
    duration: payload.meta.durationMs,
    servers: payload.servers.map((server) => ({
      id: server.id,
      status: server.status,
      grade: server.grade,
      durationMs: server.durationMs,
      calls: server.metrics?.calls || 0,
      findings: server.findings.length,
    })),
  };

  const resultsDir = path.join(PROJECT_ROOT, 'bench', 'results');
  await ensureDir(resultsDir);
  await writeJson(path.join(resultsDir, 'latest.json'), results);
  const summaryMarkdown = renderBenchSummary(results, payload);
  await writeText(path.join(resultsDir, 'summary.md'), summaryMarkdown);

  console.log(summaryMarkdown);
  if (assertions.failed) {
    console.error('bench assertions failed');
    for (const item of assertions.checks.filter((check) => !check.pass)) {
      console.error(`  - ${item.name}: ${item.actual} (required ${item.required})`);
    }
    return { exitCode: 1, results };
  }
  console.log('bench assertions passed');
  return { exitCode: 0, results };
}

function buildCorpusConfig(corpus) {
  return {
    version: 1,
    projectRoot: PROJECT_ROOT,
    defaults: {
      timeoutMs: 3000,
      budgetMs: 90000,
      maxTools: 8,
      maxOutputBytes: 65536,
      discoveryBytes: 32768,
    },
    servers: corpus.servers.map((entry) => ({
      id: entry.id,
      title: entry.id,
      transport: 'stdio',
      command: '${node}',
      args: [`${PROJECT_ROOT}/fixtures/servers/${entry.file}`],
      sandbox: {
        workspace: `.work/bench/${entry.id}`,
        root: 'root',
        ...(entry.files ? { files: entry.files } : {}),
      },
      env: entry.env || {},
      arguments: entry.arguments || {},
      errorArguments: entry.errorArguments || {},
      probeTools: entry.probeTools || null,
      allowMutating: Boolean(entry.allowMutating),
      allowWrite: Boolean(entry.allowWrite),
      timeoutMs: entry.timeoutMs || 3000,
      budgetMs: entry.budgetMs || 90000,
    })),
  };
}

function compareCorpus(payload, corpus) {
  const actual = payload.findings.filter((finding) => finding.severity === 'high' || finding.severity === 'medium');
  const expected = corpus.servers.flatMap((server) => server.expected.map((item) => ({
    server: server.id,
    probe: item.probe,
    code: item.code,
    tool: item.tool ?? null,
  })));
  const key = (item) => `${item.server}|${item.probe}|${item.code}|${item.tool || ''}`;
  const actualKeys = new Map();
  for (const finding of actual) {
    const item = { server: finding.server, probe: finding.probe, code: finding.code, tool: finding.tool || null, severity: finding.severity, title: finding.title };
    actualKeys.set(key(item), item);
  }
  const expectedKeys = new Map(expected.map((item) => [key(item), item]));

  const truePositives = [];
  const falsePositives = [];
  const falseNegatives = [];
  for (const [itemKey, item] of actualKeys) {
    if (expectedKeys.has(itemKey)) truePositives.push({ ...item, severity: actual.find((finding) => key({ server: finding.server, probe: finding.probe, code: finding.code, tool: finding.tool || null }) === itemKey)?.severity });
    else falsePositives.push(item);
  }
  for (const [itemKey, item] of expectedKeys) {
    if (!actualKeys.has(itemKey)) falseNegatives.push(item);
  }

  const tp = truePositives.length;
  const fp = falsePositives.length;
  const fn = falseNegatives.length;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 1;
  const fpRate = tp + fp > 0 ? fp / (tp + fp) : 0;

  const perServer = corpus.servers.map((server) => {
    const serverActual = actual.filter((finding) => finding.server === server.id);
    const serverExpected = expected.filter((item) => item.server === server.id);
    const matched = serverActual.filter((finding) => serverExpected.some((item) => item.probe === finding.probe && item.code === finding.code && (item.tool || null) === (finding.tool || null)));
    const extras = serverActual.filter((finding) => !serverExpected.some((item) => item.probe === finding.probe && item.code === finding.code && (item.tool || null) === (finding.tool || null)));
    const missing = serverExpected.filter((item) => !serverActual.some((finding) => item.probe === finding.probe && item.code === finding.code && (item.tool || null) === (finding.tool || null)));
    const reportServer = payload.servers.find((entry) => entry.id === server.id);
    return {
      id: server.id,
      clean: Boolean(server.clean),
      expected: serverExpected.length,
      actual: serverActual.length,
      truePositives: matched.length,
      falsePositives: extras.length,
      falseNegatives: missing.length,
      durationMs: reportServer?.durationMs || 0,
      status: reportServer?.status || 'missing',
    };
  });

  const perProbe = {};
  for (const finding of [...truePositives, ...falsePositives]) {
    perProbe[finding.probe] = perProbe[finding.probe] || { tp: 0, fp: 0, fn: 0 };
    if (expectedKeys.has(key(finding))) perProbe[finding.probe].tp += 1;
    else perProbe[finding.probe].fp += 1;
  }
  for (const item of falseNegatives) {
    perProbe[item.probe] = perProbe[item.probe] || { tp: 0, fp: 0, fn: 0 };
    perProbe[item.probe].fn += 1;
  }

  return {
    summary: {
      servers: corpus.servers.length,
      effectiveServers: payload.servers.filter((server) => !['init-failed', 'error'].includes(server.status) && (server.metrics?.calls || 0) > 0).length,
      expected: expected.length,
      actual: actual.length,
      truePositives: tp,
      falsePositives: fp,
      falseNegatives: fn,
      precision: round(precision, 4),
      recall: round(recall, 4),
      falsePositiveRate: round(fpRate, 4),
      cleanServerFalsePositives: perServer.filter((server) => server.clean).reduce((sum, server) => sum + server.actual, 0),
    },
    perServer,
    perProbe,
    truePositives,
    falsePositives,
    falseNegatives,
  };
}

function evaluateAssertions(payload, comparison) {
  const durations = payload.servers.map((server) => server.durationMs || 0);
  const maxDuration = Math.max(0, ...durations);
  const checks = [
    { name: 'corpus servers', actual: comparison.summary.servers, required: '>= 10', pass: comparison.summary.servers >= 10 },
    { name: 'true positives (medium+)', actual: comparison.summary.truePositives, required: '>= 30', pass: comparison.summary.truePositives >= 30 },
    { name: 'recall', actual: comparison.summary.recall, required: '>= 0.90', pass: comparison.summary.recall >= 0.9 },
    { name: 'false-positive rate', actual: comparison.summary.falsePositiveRate, required: '< 0.10', pass: comparison.summary.falsePositiveRate < 0.1 },
    { name: 'clean servers with medium+ findings', actual: comparison.summary.cleanServerFalsePositives, required: '== 0', pass: comparison.summary.cleanServerFalsePositives === 0 },
    { name: 'max server duration (ms)', actual: maxDuration, required: '< 180000', pass: maxDuration < 180000 },
  ];
  return { failed: checks.some((check) => !check.pass), checks, maxDuration };
}

function renderBenchSummary(results, payload) {
  const lines = [];
  const s = results.summary;
  lines.push('# mcp-probe bench (labeled corpus)');
  lines.push('');
  lines.push(`- corpus: ${s.servers} servers, ${s.expected} expected medium+ findings`);
  lines.push(`- results: TP ${s.truePositives}, FP ${s.falsePositives}, FN ${s.falseNegatives}`);
  lines.push(`- precision ${s.precision}, recall ${s.recall}, false-positive rate ${s.falsePositiveRate}`);
  lines.push(`- clean-server false positives: ${s.cleanServerFalsePositives}`);
  lines.push(`- total duration: ${Math.round(results.duration / 1000)}s; max per-server: ${Math.round(results.assertions.maxDuration / 100) / 10}s`);
  lines.push('');
  lines.push('| Server | Expected | TP | FP | FN | Status | Time |');
  lines.push('|---|---|---|---|---|---|---|');
  for (const server of results.perServer) {
    lines.push(`| ${escapeMarkdownCell(server.id)}${server.clean ? ' *(clean)*' : ''} | ${server.expected} | ${server.truePositives} | ${server.falsePositives} | ${server.falseNegatives} | ${server.status} | ${Math.round(server.durationMs / 100) / 10}s |`);
  }
  lines.push('');
  if (results.falsePositives.length > 0) {
    lines.push('## False positives');
    lines.push('');
    lines.push('| Server | Probe | Code | Tool | Severity |');
    lines.push('|---|---|---|---|---|');
    for (const finding of results.falsePositives) {
      lines.push(`| ${escapeMarkdownCell(finding.server)} | ${finding.probe} | ${finding.code} | ${escapeMarkdownCell(finding.tool || '-')} | ${finding.severity} |`);
    }
    lines.push('');
  }
  if (results.falseNegatives.length > 0) {
    lines.push('## False negatives');
    lines.push('');
    lines.push('| Server | Probe | Code | Tool |');
    lines.push('|---|---|---|---|');
    for (const finding of results.falseNegatives) {
      lines.push(`| ${escapeMarkdownCell(finding.server)} | ${finding.probe} | ${finding.code} | ${escapeMarkdownCell(finding.tool || '-')} |`);
    }
    lines.push('');
  }
  lines.push('## Assertions');
  lines.push('');
  lines.push('| Check | Actual | Required | Pass |');
  lines.push('|---|---|---|---|');
  for (const check of results.assertions.checks) {
    lines.push(`| ${check.name} | ${check.actual} | ${check.required} | ${check.pass ? 'yes' : 'NO'} |`);
  }
  return `${lines.join('\n')}\n`;
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
