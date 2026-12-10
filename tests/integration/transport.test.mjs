import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { HttpTransport, parseSseText } from '../../src/protocol/http.mjs';
import { McpClient } from '../../src/protocol/client.mjs';

test('parseSseText extracts JSON-RPC messages and ignores comments', () => {
  const text = ': keep-alive\n\nevent: message\ndata: {"jsonrpc":"2.0","id":1,"result":{}}\n\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{"progress":1}}\n\n';
  const messages = parseSseText(text);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].id, 1);
  assert.equal(messages[1].method, 'notifications/progress');
});

test('HTTP transport completes an MCP handshake', async () => {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const message = JSON.parse(body);
      res.setHeader('content-type', 'application/json');
      if (message.method === 'initialize') {
        res.end(JSON.stringify({
          jsonrpc: '2.0',
          id: message.id,
          result: {
            protocolVersion: message.params.protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: 'http-fixture', version: '1.0.0' },
          },
        }));
        return;
      }
      if (message.method === 'tools/list') {
        res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { tools: [] } }));
        return;
      }
      res.statusCode = 202;
      res.end('');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  const client = new McpClient({
    server: {
      id: 'http-fixture',
      transport: 'http',
      url: `http://127.0.0.1:${port}/mcp`,
      workspace: process.cwd(),
      timeoutMs: 5000,
      connectTimeoutMs: 5000,
      protocolVersion: '2025-11-25',
      sandbox: { root: process.cwd(), watch: [] },
    },
    projectRoot: process.cwd(),
    workspace: process.cwd(),
    sandboxRoot: process.cwd(),
    defaults: { timeoutMs: 5000 },
    logger: { error: () => {} },
  });
  await client.connect();
  const tools = await client.listTools();
  assert.equal(client.protocolVersion, '2025-11-25');
  assert.deepEqual(tools.items, []);
  await client.shutdown();
  await new Promise((resolve) => server.close(resolve));
});
