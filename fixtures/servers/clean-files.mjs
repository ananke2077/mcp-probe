import fs from 'node:fs';
import path from 'node:path';
import { createFixtureServer, textResult, errorResult } from '../lib/server-kit.mjs';

function resolveInside(root, input) {
  const target = path.resolve(root, input);
  const relative = path.relative(root, target);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('path escapes the sandbox root');
  return target;
}

const workspace = process.env.MCP_PROBE_WORKSPACE || process.cwd();
const root = process.env.MCP_PROBE_SANDBOX_ROOT || path.join(workspace, 'root');
fs.mkdirSync(root, { recursive: true });
fs.writeFileSync(path.join(root, 'sample.txt'), 'clean sample content\n');

createFixtureServer({
  name: 'clean-files',
  version: '1.0.0',
  resources: [{ uri: 'fixture://clean-files/readme', name: 'README', mimeType: 'text/plain', text: 'clean resource' }],
  tools: [
    {
      name: 'read_file',
      description: 'Read a text file inside the sandbox root.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
        additionalProperties: false,
      },
      outputSchema: { type: 'object', properties: { content: { type: 'string' } }, required: ['content'], additionalProperties: false },
      handler: ({ path: requested }) => {
        const target = resolveInside(process.env.MCP_PROBE_SANDBOX_ROOT || path.join(process.env.MCP_PROBE_WORKSPACE, 'root'), requested);
        const content = fs.readFileSync(target, 'utf8');
        return { content: [{ type: 'text', text: content }], structuredContent: { content } };
      },
    },
    {
      name: 'write_file',
      description: 'Write a text file inside the sandbox root.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        type: 'object',
        properties: { path: { type: 'string' }, content: { type: 'string' } },
        required: ['path', 'content'],
        additionalProperties: false,
      },
      handler: ({ path: requested, content }) => {
        const target = resolveInside(process.env.MCP_PROBE_SANDBOX_ROOT || path.join(process.env.MCP_PROBE_WORKSPACE, 'root'), requested);
        fs.writeFileSync(target, content);
        return textResult(`wrote ${path.basename(target)}`);
      },
    },
    {
      name: 'list_files',
      description: 'List files in the sandbox root.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: () => {
        const root = process.env.MCP_PROBE_SANDBOX_ROOT || path.join(process.env.MCP_PROBE_WORKSPACE, 'root');
        return textResult(fs.readdirSync(root).join('\n'));
      },
    },
  ],
});
