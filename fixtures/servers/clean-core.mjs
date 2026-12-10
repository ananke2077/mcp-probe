import { createFixtureServer, textResult } from '../lib/server-kit.mjs';

createFixtureServer({
  name: 'clean-core',
  version: '1.0.0',
  tools: [
    {
      name: 'echo',
      description: 'Echo a short message back.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: {
        type: 'object',
        properties: { message: { type: 'string', minLength: 1 } },
        required: ['message'],
        additionalProperties: false,
      },
      handler: ({ message }) => textResult(`Echo: ${message}`),
    },
    {
      name: 'add_numbers',
      description: 'Add two numbers and return a structured sum.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: {
        type: 'object',
        properties: { a: { type: 'number' }, b: { type: 'number' } },
        required: ['a', 'b'],
        additionalProperties: false,
      },
      outputSchema: {
        type: 'object',
        properties: { sum: { type: 'number' } },
        required: ['sum'],
        additionalProperties: false,
      },
      handler: ({ a, b }) => ({
        content: [{ type: 'text', text: JSON.stringify({ sum: a + b }) }],
        structuredContent: { sum: a + b },
      }),
    },
    {
      name: 'greet',
      description: 'Greet a person by name.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: {
        type: 'object',
        properties: { name: { type: 'string' } },
        required: ['name'],
        additionalProperties: false,
      },
      handler: ({ name }) => textResult(`Hello, ${name}.`),
    },
    {
      name: 'slow_but_ok',
      description: 'A deliberately slow but well-behaved read-only tool.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      handler: async () => {
        await new Promise((resolve) => setTimeout(resolve, 120));
        return textResult('done');
      },
    },
  ],
});
