import { createFixtureServer, textResult } from '../lib/server-kit.mjs';

const tools = Array.from({ length: 5 }, (_, index) => ({
  name: `paged_${index + 1}`,
  description: `Tool ${index + 1}; pagination cursor never advances.`,
  annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'], additionalProperties: false },
  handler: ({ value }) => textResult(`${index + 1}:${value}`),
}));

createFixtureServer({
  name: 'bad-pagination',
  version: '1.0.0',
  defects: { paginationLoop: true },
  pageSize: 2,
  tools,
});
