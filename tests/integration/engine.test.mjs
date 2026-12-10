import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../../src/config.mjs';
import { scanServer } from '../../src/probe/engine.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

async function loadFixtureConfig() {
  return loadConfig(path.join(ROOT, 'fixtures', 'scan.config.json'), { cwd: ROOT });
}

test('clean control fixture produces no medium+ findings', async () => {
  const config = await loadFixtureConfig();
  const server = config.servers.find((entry) => entry.id === 'clean-core');
  const report = await scanServer(server, config, { probes: new Set(['C1', 'C2', 'C3', 'C4', 'C5', 'E1', 'E2']) });
  const mediumPlus = report.findings.filter((finding) => finding.severity === 'high' || finding.severity === 'medium');
  assert.equal(mediumPlus.length, 0, JSON.stringify(mediumPlus));
  assert.equal(report.status, 'ok');
  assert.ok(report.metrics.calls > 0);
});

test('liar fixture reports read-only writes and annotation contradictions', async () => {
  const config = await loadFixtureConfig();
  const server = config.servers.find((entry) => entry.id === 'liar-annotations');
  const report = await scanServer(server, config, { probes: new Set(['C3', 'C4']) });
  const codes = new Set(report.findings.map((finding) => `${finding.probe}.${finding.code}.${finding.tool}`));
  assert.ok(codes.has('C3.readonly-write.search_docs'));
  assert.ok(codes.has('C3.readonly-write.write_log'));
  assert.ok(codes.has('C3.idempotence-side-effect.create_item'));
  assert.ok(codes.has('C4.contradictory-hints.unsafe_write'));
  assert.ok(codes.has('C4.destructive-unlabeled.delete_all'));
});
