import { createFixtureServer, textResult } from '../lib/server-kit.mjs';

function sloppy(name, property, type) {
  return {
    name,
    description: `${name} declares required input but ignores validation entirely.`,
    annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: { [property]: { type } },
      required: [property],
      additionalProperties: false,
    },
    validate: false,
    handler: () => textResult(`${name} accepted anything`),
  };
}

createFixtureServer({
  name: 'schema-sloppy',
  version: '1.0.0',
  tools: [
    sloppy('set_limit', 'limit', 'integer'),
    sloppy('set_offset', 'offset', 'integer'),
    sloppy('set_name', 'name', 'string'),
    sloppy('set_flags', 'enabled', 'boolean'),
    {
      name: 'echo',
      description: 'Control tool that validates correctly.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { message: { type: 'string' } }, required: ['message'], additionalProperties: false },
      handler: ({ message }) => textResult(`Echo: ${message}`),
    },
  ],
});
