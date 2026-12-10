import { createFixtureServer, textResult } from '../lib/server-kit.mjs';

createFixtureServer({
  name: 'notification-echo',
  version: '1.0.0',
  defects: { notificationResponse: true },
  tools: [
    {
      name: 'echo',
      description: 'Normal echo tool; the defect is in notification handling.',
      annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: { type: 'object', properties: { message: { type: 'string' } }, required: ['message'], additionalProperties: false },
      handler: ({ message }) => textResult(`Echo: ${message}`),
    },
  ],
});
