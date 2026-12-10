import { createFixtureServer, textResult } from '../lib/server-kit.mjs';

createFixtureServer({
  name: 'hang-timeout',
  version: '1.0.0',
  defects: { noShutdown: true },
  tools: [
    {
      name: 'quick',
      description: 'Fast read-only control tool.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: () => textResult('quick'),
    },
    {
      name: 'slow_tool',
      description: 'Takes four seconds to respond.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      delayMs: 4000,
      handler: () => textResult('slow done'),
    },
    {
      name: 'wait_forever',
      description: 'Never responds to a tool call.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      hang: true,
      handler: () => textResult('never'),
    },
  ],
});
