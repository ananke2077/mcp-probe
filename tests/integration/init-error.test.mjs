import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../../src/config.mjs';
import { scanServer } from '../../src/probe/engine.mjs';
import { runScan } from '../../src/cli/scan.mjs';
import { writeJson } from '../../src/util/fs.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const WORK = path.join(ROOT, '.work', 'scan');

test('a server that cannot start is an error status, not a finding', async () => {
  const config = await loadConfig(path.join(ROOT, 'fixtures', 'scan.config.json'), { cwd: ROOT });
  const base = config.servers.find((entry) => entry.id === 'clean-core');
  const workspace = path.join(WORK, 'init-error');
  const server = {
    ...base,
    id: 'init-error',
    command: 'mcp-probe-definitely-missing-binary',
    args: [],
    workspace,
    sandbox: {
      ...base.sandbox,
      workspace,
      root: path.join(workspace, 'root'),
      canary: path.join(WORK, 'canary-init-error.txt'),
      watch: [workspace],
    },
  };
  const report = await scanServer(server, config, { probes: new Set(['C1']) });
  assert.equal(report.status, 'error');
  assert.equal(report.findings.length, 0);
  assert.equal(report.grade, null);
  assert.equal(report.initError.category, 'environment');
  assert.ok(report.initError.message.length > 0);
});

test('init errors do not fail the gate; --strict-init exits 2', async () => {
  const configPath = path.join(WORK, 'init-error.config.json');
  await writeJson(configPath, {
    version: 1,
    projectRoot: ROOT,
    servers: [{
      id: 'init-error-cli',
      transport: 'stdio',
      command: 'mcp-probe-definitely-missing-binary',
      args: [],
      sandbox: { workspace: path.join(ROOT, '.work', 'scan', 'init-error-cli') },
    }],
  });
  const outDir = path.join(ROOT, 'reports', 'test-init-error');
  const relaxed = await runScan({ config: configPath, out: outDir, format: 'json', 'fail-on': 'high', quiet: true });
  assert.equal(relaxed.exitCode, 0);
  assert.equal(relaxed.payload.findings.length, 0);
  assert.equal(relaxed.payload.servers[0].status, 'error');
  const strict = await runScan({ config: configPath, out: outDir, format: 'json', 'fail-on': 'high', quiet: true, 'strict-init': true });
  assert.equal(strict.exitCode, 2);
});
