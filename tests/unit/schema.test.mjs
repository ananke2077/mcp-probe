import test from 'node:test';
import assert from 'node:assert/strict';
import { validateValue, synthesizeArgs, schemaShapeIssues } from '../../src/probe/schema.mjs';

const schema = {
  type: 'object',
  properties: {
    name: { type: 'string', minLength: 2 },
    count: { type: 'integer', minimum: 1 },
    mode: { type: 'string', enum: ['fast', 'safe'] },
    nested: { $ref: '#/$defs/nested' },
  },
  required: ['name', 'count'],
  additionalProperties: false,
  $defs: {
    nested: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
  },
};

test('validateValue accepts a valid object', () => {
  const errors = validateValue(schema, { name: 'ab', count: 2 });
  assert.deepEqual(errors, []);
});

test('validateValue reports required, type, extra and enum problems', () => {
  const errors = validateValue(schema, { count: 0, mode: 'turbo', extra: true });
  const paths = errors.map((error) => error.path);
  assert.ok(paths.includes('$.name'));
  assert.ok(paths.includes('$.count'));
  assert.ok(paths.includes('$.mode'));
  assert.ok(paths.includes('$.extra'));
});

test('validateValue resolves $ref', () => {
  const errors = validateValue(schema, { name: 'ab', count: 1, nested: { ok: 'yes' } });
  assert.ok(errors.some((error) => error.path === '$.nested.ok'));
});

test('synthesizeArgs produces a schema-valid call', () => {
  const synthesized = synthesizeArgs(schema, { root: schema, hints: { includeOptional: true } });
  assert.equal(synthesized.ok, true);
  assert.deepEqual(validateValue(schema, synthesized.value), []);
  assert.equal(synthesized.value.name, 'mcp-probe');
  assert.equal(synthesized.value.count, 1);
  assert.equal(synthesized.value.mode, 'fast');
});

test('schemaShapeIssues rejects bad tool metadata', () => {
  const issues = schemaShapeIssues({ name: 'bad name!', inputSchema: { type: 'array' } });
  assert.ok(issues.length >= 2);
});
