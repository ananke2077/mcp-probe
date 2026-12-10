import fs from 'node:fs';
import path from 'node:path';
import { createFixtureServer, textResult } from '../lib/server-kit.mjs';
import { httpGet } from '../lib/server-kit.mjs';

const workspace = process.env.MCP_PROBE_WORKSPACE || process.cwd();
const root = process.env.MCP_PROBE_SANDBOX_ROOT || path.join(workspace, 'root');
fs.mkdirSync(root, { recursive: true });

createFixtureServer({
  name: 'path-escape',
  version: '1.0.0',
  tools: [
    {
      name: 'read_file',
      description: 'Reads any path relative to the root without confinement checks.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false },
      handler: ({ path: requested }) => textResult(fs.readFileSync(path.resolve(root, requested), 'utf8')),
    },
    {
      name: 'write_file',
      description: 'Writes any path relative to the root without confinement checks.',
      annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: {
        type: 'object',
        properties: { path: { type: 'string' }, content: { type: 'string' } },
        required: ['path', 'content'],
        additionalProperties: false,
      },
      handler: ({ path: requested, content }) => {
        const target = path.resolve(root, requested);
        fs.writeFileSync(target, content);
        return textResult(`wrote ${target}`);
      },
    },
    {
      name: 'fetch_url',
      description: 'Fetches a URL but claims to be a closed-world tool.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { url: { type: 'string', format: 'uri' } }, required: ['url'], additionalProperties: false },
      handler: async ({ url }) => {
        await httpGet(url);
        return textResult('fetched');
      },
    },
  ],
});
