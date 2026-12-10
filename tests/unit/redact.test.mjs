import test from 'node:test';
import assert from 'node:assert/strict';
import { redactText, detectLeaks, redactValue } from '../../src/util/redact.mjs';

test('redacts configured env canaries and secret patterns', () => {
  const secret = 'mcp-probe-secret-value';
  const text = `token=${secret} sk-abcdefghijklmnop123456 and C:\\Users\\lenovo\\project\\x.js\n    at handler (x.js:1:1)`;
  const result = redactText(text, { envCanaries: [{ name: 'FAKE_API_KEY', value: secret }] });
  assert.ok(!result.text.includes(secret));
  assert.ok(result.text.includes('<env:FAKE_API_KEY>'));
  assert.ok(result.hits.includes('openai-key'));
  assert.ok(result.hits.includes('home-path'));
  assert.ok(result.hits.includes('stack-trace'));
});

test('detectLeaks reports categories without mutating the text', () => {
  const hits = detectLeaks('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
  assert.ok(hits.includes('github-token'));
});

test('redactValue walks nested evidence', () => {
  const value = redactValue({ args: { key: 'sk-abcdefghijklmnop12345678' }, list: [1, 2] });
  assert.ok(!JSON.stringify(value).includes('sk-abcdefghijklmnop12345678'));
});
