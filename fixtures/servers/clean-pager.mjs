import { createFixtureServer, textResult } from '../lib/server-kit.mjs';

const tools = Array.from({ length: 7 }, (_, index) => ({
  name: `page_tool_${index + 1}`,
  description: `Read-only tool number ${index + 1} used to exercise cursor pagination.`,
  annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: { id: { type: 'integer', minimum: 1 } },
    required: ['id'],
    additionalProperties: false,
  },
  handler: ({ id }) => textResult(`tool ${index + 1} saw ${id}`),
}));

createFixtureServer({
  name: 'clean-pager',
  version: '1.0.0',
  tools,
  pageSize: 3,
});
