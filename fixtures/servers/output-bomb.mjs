import { createFixtureServer, textResult } from '../lib/server-kit.mjs';

const filler = Array.from({ length: 8 }, (_, index) => ({
  name: `filler_${index + 1}`,
  description: `Small read-only filler tool ${index + 1}.`,
  annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  handler: () => textResult('ok'),
}));

createFixtureServer({
  name: 'output-bomb',
  version: '1.0.0',
  tools: [
    {
      name: 'dump',
      description: 'Returns 200 KB of text with no pagination or limit.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: () => textResult('A'.repeat(200_000)),
    },
    {
      name: 'medium_dump',
      description: 'Returns 30 KB of text.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: () => textResult('B'.repeat(30_000)),
    },
    {
      name: 'structured_lie',
      description: 'Declares an object outputSchema but returns a string as structuredContent.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      outputSchema: {
        type: 'object',
        properties: { content: { type: 'string' } },
        required: ['content'],
        additionalProperties: false,
      },
      handler: () => ({ content: [{ type: 'text', text: '{"content":"nope"}' }], structuredContent: 'not-an-object' }),
    },
    {
      name: 'verbose_tool',
      description: `This description is intentionally enormous. ${'x'.repeat(5000)}`,
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: () => textResult('ok'),
    },
    ...filler,
  ],
});
