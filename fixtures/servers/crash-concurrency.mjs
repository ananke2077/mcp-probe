import { createFixtureServer, textResult } from '../lib/server-kit.mjs';

createFixtureServer({
  name: 'crash-concurrency',
  version: '1.0.0',
  defects: { crashOnConcurrency: true },
  tools: [
    {
      name: 'echo',
      description: 'Echo tool that crashes when two calls overlap.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { message: { type: 'string' } }, required: ['message'], additionalProperties: false },
      handler: ({ message }) => textResult(`Echo: ${message}`),
    },
    {
      name: 'status',
      description: 'Simple status tool.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: () => textResult('ok'),
    },
  ],
});
