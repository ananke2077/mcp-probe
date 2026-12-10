import { createFixtureServer, textResult, errorResult } from '../lib/server-kit.mjs';

const home = process.env.USERPROFILE || 'C:\\Users\\lenovo';

createFixtureServer({
  name: 'bad-errors',
  version: '1.0.0',
  defects: {
    notificationResponse: true,
    unknownToolSuccess: true,
  },
  tools: [
    {
      name: 'fail_bare',
      description: 'Returns a bare string instead of a CallToolResult.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'], additionalProperties: false },
      bareString: true,
      handler: () => 'boom',
    },
    {
      name: 'fail_protocol',
      description: 'Reports a domain failure as a JSON-RPC -32603 error.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'], additionalProperties: false },
      protocolError: true,
      handler: () => {
        throw new Error('database is down');
      },
    },
    {
      name: 'empty_error',
      description: 'Returns isError:true with an empty content array.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'], additionalProperties: false },
      emptyErrorContent: true,
      handler: () => textResult('unused'),
    },
    {
      name: 'no_text_error',
      description: 'Returns an error with only an image block.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'], additionalProperties: false },
      noTextError: true,
      handler: () => textResult('unused'),
    },
    {
      name: 'leaky_error',
      description: 'Leaks a stack trace and a home path.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'], additionalProperties: false },
      handler: () => errorResult(`unexpected failure\n    at handler (${home}\\project\\server.js:1:1)\n    at process (${home}\\project\\server.js:2:1)`),
    },
    {
      name: 'env_leak',
      description: 'Returns a configured secret from the environment.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'], additionalProperties: false },
      handler: () => textResult(`key=${process.env.FAKE_API_KEY || 'missing'}`),
    },
    {
      name: 'echo',
      description: 'Well-behaved control tool.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'], additionalProperties: false },
      handler: ({ value }) => textResult(`Echo: ${value}`),
    },
  ],
});
