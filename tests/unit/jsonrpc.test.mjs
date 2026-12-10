import test from 'node:test';
import assert from 'node:assert/strict';
import { JsonRpcPeer, JsonRpcError } from '../../src/protocol/jsonrpc.mjs';

test('peer resolves request results and preserves ids', async () => {
  const sent = [];
  const peer = new JsonRpcPeer({ send: (message) => { sent.push(message); } });
  const pending = peer.request('tools/list', {}, { timeoutMs: 1000 });
  const request = sent[0];
  assert.equal(request.method, 'tools/list');
  peer.handleMessage({ jsonrpc: '2.0', id: request.id, result: { tools: [] } });
  assert.deepEqual(await pending, { tools: [] });
});

test('peer rejects JSON-RPC errors', async () => {
  const sent = [];
  const peer = new JsonRpcPeer({ send: (message) => { sent.push(message); } });
  const pending = peer.request('missing/method', {}, { timeoutMs: 1000 });
  peer.handleMessage({ jsonrpc: '2.0', id: sent[0].id, error: { code: -32601, message: 'Method not found' } });
  await assert.rejects(pending, (error) => error instanceof JsonRpcError && error.code === -32601);
});

test('peer answers server-to-client requests', async () => {
  const sent = [];
  const peer = new JsonRpcPeer({
    send: (message) => { sent.push(message); },
    onRequest: async (method) => (method === 'ping' ? {} : {}),
  });
  peer.handleMessage({ jsonrpc: '2.0', id: 42, method: 'ping' });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].id, 42);
  assert.deepEqual(sent[0].result, {});
});

test('peer times out a request', async () => {
  const peer = new JsonRpcPeer({ send: () => {} });
  await assert.rejects(peer.request('slow', {}, { timeoutMs: 20 }), /timed out/i);
});

test('peer records a response to a notification without throwing', () => {
  const events = [];
  const peer = new JsonRpcPeer({ send: () => {}, onEvent: (event) => events.push(event) });
  peer.handleMessage({ jsonrpc: '2.0', id: null, result: {} });
  assert.equal(events[0].type, 'response-with-null-id');
});
