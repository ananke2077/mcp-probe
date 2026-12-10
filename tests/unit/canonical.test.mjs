import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReportPayload, buildBaseline, compareWithBaseline, evaluateGate, findingFingerprint } from '../../src/report/canonical.mjs';

function finding(server, probe, code, tool, severity = 'high') {
  return {
    server,
    probe,
    code,
    tool,
    instance: '',
    severity,
    confidence: 'high',
    category: 'contract',
    title: `${probe}.${code}`,
    detail: 'detail',
    evidence: {},
    remediation: '',
    spec: '',
    fingerprint: findingFingerprint(server, { probe, code, tool }),
  };
}

function payload(servers) {
  return buildReportPayload({
    servers,
    config: { path: 'x', projectRoot: 'y' },
    options: { failOn: 'high' },
    startedAt: Date.now(),
    finishedAt: Date.now(),
  });
}

test('fingerprints are stable and ignore volatile evidence', () => {
  const left = findingFingerprint('s', { probe: 'C3', code: 'readonly-write', tool: 't' });
  const right = findingFingerprint('s', { probe: 'C3', code: 'readonly-write', tool: 't' });
  assert.equal(left, right);
  const other = findingFingerprint('s', { probe: 'C3', code: 'readonly-write', tool: 'other' });
  assert.notEqual(left, other);
});

test('baseline diff classifies new, resolved and changed findings', () => {
  const before = payload([{ id: 's', status: 'ok', grade: 'A', durationMs: 1, findings: [finding('s', 'C3', 'readonly-write', 't', 'high')] }]);
  const baseline = buildBaseline(before);
  const after = payload([{ id: 's', status: 'ok', grade: 'A', durationMs: 1, findings: [finding('s', 'C3', 'readonly-write', 't', 'medium'), finding('s', 'O1', 'oversized-output', 'u')] }]);
  const diff = compareWithBaseline(after, baseline);
  assert.equal(diff.new.length, 1);
  assert.equal(diff.changed.length, 1);
  assert.equal(diff.resolved.length, 0);
});

test('gate fails on findings at or above the threshold', () => {
  const report = payload([{ id: 's', status: 'degraded', grade: 'C', durationMs: 1, findings: [finding('s', 'O1', 'oversized-output', 'u')] }]);
  assert.equal(evaluateGate(report, { failOn: 'high' }).failed, true);
  assert.equal(evaluateGate(report, { failOn: 'none' }).failed, false);
});
