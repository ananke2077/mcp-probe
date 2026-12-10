import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../../src/config.mjs';
import { scanServer } from '../../src/probe/engine.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

test('a server that cannot start is an error status, not a finding', async () => {
  const config = await loadConfig(path.join(ROOT, 'fixtures', 'scan.config.json'), { cwd: ROOT });
  const base = config.servers.find((entry) => entry.id === 'clean-core');
  const workspace = path.join(ROOT, '.work', 'scan', 'init-error');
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
      canary: path.join(ROOT, '.work', 'scan', 'canary-init-error.txt'),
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
