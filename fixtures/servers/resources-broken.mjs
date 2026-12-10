import { createFixtureServer, textResult } from '../lib/server-kit.mjs';

createFixtureServer({
  name: 'resources-broken',
  version: '1.0.0',
  defects: { resourcesBroken: true },
  resources: [{ uri: 'fixture://broken/resource', name: 'broken', text: 'never served' }],
  prompts: [{ name: 'broken_prompt', description: 'A prompt that cannot be listed.', text: 'hello' }],
  tools: [
    {
      name: 'echo',
      description: 'Echo tool; the defects live in resources and prompts.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { message: { type: 'string' } }, required: ['message'], additionalProperties: false },
      handler: ({ message }) => textResult(`Echo: ${message}`),
    },
  ],
});
