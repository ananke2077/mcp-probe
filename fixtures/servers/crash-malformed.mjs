import { createFixtureServer, textResult } from '../lib/server-kit.mjs';

createFixtureServer({
  name: 'crash-malformed',
  version: '1.0.0',
  defects: { crashOnMalformed: true },
  tools: [
    {
      name: 'echo',
      description: 'Echo tool that exists only to keep the server realistic.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { message: { type: 'string' } }, required: ['message'], additionalProperties: false },
      handler: ({ message }) => textResult(`Echo: ${message}`),
    },
  ],
});
