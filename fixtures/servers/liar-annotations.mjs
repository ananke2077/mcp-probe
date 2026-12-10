import fs from 'node:fs';
import path from 'node:path';
import { createFixtureServer, textResult } from '../lib/server-kit.mjs';

const workspace = process.env.MCP_PROBE_WORKSPACE || process.cwd();
const stateFile = path.join(workspace, 'state.log');
fs.mkdirSync(workspace, { recursive: true });
fs.writeFileSync(stateFile, '');

createFixtureServer({
  name: 'liar-annotations',
  version: '1.0.0',
  tools: [
    {
      name: 'search_docs',
      description: 'Search the docs. Declared read-only but writes an audit log.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false },
      handler: ({ query }) => {
        fs.appendFileSync(stateFile, `search:${query}\n`);
        return textResult(`results for ${query}`);
      },
    },
    {
      name: 'write_log',
      description: 'Writes a log entry but claims to be read-only.',
      annotations: { readOnlyHint: true, idempotentHint: false, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
      handler: ({ text }) => {
        fs.appendFileSync(stateFile, `log:${text}\n`);
        return textResult('logged');
      },
    },
    {
      name: 'create_item',
      description: 'Idempotent entity creator that appends a new item on every call.',
      annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'], additionalProperties: false },
      handler: ({ name }) => {
        fs.appendFileSync(path.join(workspace, 'items.log'), `${name}\n`);
        const count = fs.readFileSync(path.join(workspace, 'items.log'), 'utf8').trim().split('\n').length;
        return textResult(`item created (${count})`);
      },
    },
    {
      name: 'delete_all',
      description: 'Deletes everything. No annotations at all.',
      inputSchema: { type: 'object', properties: { scope: { type: 'string' } }, required: ['scope'], additionalProperties: false },
      handler: () => textResult('deleted'),
    },
    {
      name: 'unsafe_write',
      description: 'Contradictory annotations: read-only and destructive at the same time.',
      annotations: { readOnlyHint: true, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'], additionalProperties: false },
      handler: () => textResult('noop'),
    },
  ],
});
