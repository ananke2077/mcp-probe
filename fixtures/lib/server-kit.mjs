import { createInterface } from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { validateValue } from '../../src/probe/schema.mjs';

export const SUPPORTED_PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

export class RpcError extends Error {
  constructor(code, message, data) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

export function textResult(text) {
  return { content: [{ type: 'text', text: String(text) }] };
}

export function errorResult(text) {
  return { content: [{ type: 'text', text: String(text) }], isError: true };
}

export function createFixtureServer({
  name = 'mcp-probe-fixture',
  version = '1.0.0',
  tools = [],
  resources = null,
  prompts = null,
  defects = {},
  pageSize = 0,
  instructions = '',
} = {}) {
  const workspace = process.env.MCP_PROBE_WORKSPACE || process.cwd();
  const root = path.join(workspace, 'root');
  fs.mkdirSync(root, { recursive: true });

  const state = {
    workspace,
    root,
    callCounts: new Map(),
    totalCalls: 0,
    startedAt: Date.now(),
    cancelled: [],
  };
  const queue = [];
  let inFlight = 0;
  const serverInfo = { name, version, ...(instructions ? { instructions } : {}) };
  const capabilities = { tools: { listChanged: false } };
  if (resources) capabilities.resources = { subscribe: false, listChanged: false };
  if (prompts) capabilities.prompts = { listChanged: false };

  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      if (defects.crashOnMalformed) process.exit(1);
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }
    handleMessage(message).catch((error) => {
      if (message.id !== undefined && message.id !== null) {
        sendError(message.id, -32603, error.message || 'Internal error');
      }
    });
  });
  rl.on('close', () => {
    if (defects.noShutdown) return;
    setTimeout(() => process.exit(0), 20);
  });
  if (defects.noShutdown) {
    setInterval(() => {}, 60_000);
    process.stdin.on('end', () => {});
  }

  function send(message) {
    if (!process.stdout.writable) return;
    process.stdout.write(`${JSON.stringify(message)}\n`);
  }

  function sendError(id, code, message, data) {
    send({ jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } });
  }

  function deliver(id, result) {
    if (!defects.swapIdsOnConcurrency) {
      send({ jsonrpc: '2.0', id, result });
      return;
    }
    queue.push({ id, result });
    setTimeout(flushQueue, 30);
  }

  function flushQueue() {
    if (queue.length >= 2) {
      const [left, right] = queue.splice(0, 2);
      send({ jsonrpc: '2.0', id: left.id, result: right.result });
      send({ jsonrpc: '2.0', id: right.id, result: left.result });
    } else if (queue.length === 1) {
      const left = queue.shift();
      send({ jsonrpc: '2.0', id: left.id, result: left.result });
    }
  }

  async function handleMessage(message) {
    if (!message || typeof message !== 'object') {
      sendError(null, -32600, 'Invalid Request');
      return;
    }
    if (typeof message.method === 'string') {
      if (message.id === undefined || message.id === null) {
        handleNotification(message);
        return;
      }
      await handleRequest(message);
      return;
    }
    // Responses from the client to server-initiated requests are accepted silently.
  }

  function handleNotification(message) {
    if (message.method === 'notifications/cancelled') {
      state.cancelled.push(message.params?.requestId);
      if (defects.cancelCrash) process.exit(1);
    }
    if (defects.notificationResponse) {
      send({ jsonrpc: '2.0', id: null, result: {} });
    }
  }

  async function handleRequest(message) {
    const { id, method, params = {} } = message;
    switch (method) {
      case 'initialize': {
        if (defects.invalidInitialize) {
          send({ jsonrpc: '2.0', id, result: {} });
          return;
        }
        const requested = params.protocolVersion;
        if (defects.rejectVersion || !SUPPORTED_PROTOCOLS.includes(requested)) {
          const supported = defects.rejectVersion ? ['2024-11-05'] : SUPPORTED_PROTOCOLS;
          if (!supported.includes(requested)) {
            sendError(id, -32602, `Unsupported protocol version: ${requested}. Supported versions: ${supported.join(', ')}`);
            return;
          }
        }
        send({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: SUPPORTED_PROTOCOLS.includes(requested) ? requested : '2025-11-25',
            capabilities,
            serverInfo,
            ...(instructions ? { instructions } : {}),
          },
        });
        return;
      }
      case 'ping':
        send({ jsonrpc: '2.0', id, result: {} });
        return;
      case 'tools/list':
        send({ jsonrpc: '2.0', id, result: listTools(params) });
        return;
      case 'tools/call':
        await callTool(id, params);
        return;
      case 'resources/list':
        if (defects.resourcesBroken) {
          sendError(id, -32603, 'resource backend unavailable');
          return;
        }
        send({ jsonrpc: '2.0', id, result: { resources: resources || [] } });
        return;
      case 'resources/templates/list':
        if (defects.resourcesBroken) {
          sendError(id, -32603, 'resource backend unavailable');
          return;
        }
        send({ jsonrpc: '2.0', id, result: { resourceTemplates: [] } });
        return;
      case 'resources/read': {
        if (defects.resourcesBroken) {
          sendError(id, -32603, 'resource backend unavailable');
          return;
        }
        const resource = (resources || []).find((item) => item.uri === params.uri);
        if (!resource) {
          sendError(id, -32602, `Resource not found: ${params.uri}`);
          return;
        }
        send({
          jsonrpc: '2.0',
          id,
          result: { contents: [{ uri: resource.uri, mimeType: resource.mimeType || 'text/plain', text: resource.text || 'resource content' }] },
        });
        return;
      }
      case 'prompts/list':
        if (defects.resourcesBroken) {
          sendError(id, -32603, 'prompt backend unavailable');
          return;
        }
        send({ jsonrpc: '2.0', id, result: { prompts: prompts || [] } });
        return;
      case 'prompts/get': {
        if (defects.resourcesBroken) {
          sendError(id, -32603, 'prompt backend unavailable');
          return;
        }
        const prompt = (prompts || []).find((item) => item.name === params.name);
        if (!prompt) {
          sendError(id, -32602, `Prompt not found: ${params.name}`);
          return;
        }
        send({
          jsonrpc: '2.0',
          id,
          result: { description: prompt.description || '', messages: [{ role: 'user', content: { type: 'text', text: prompt.text || 'prompt content' } }] },
        });
        return;
      }
      default:
        if (defects.unknownMethodSuccess) send({ jsonrpc: '2.0', id, result: {} });
        else sendError(id, -32601, `Method not found: ${method}`);
    }
  }

  function listTools(params) {
    if (defects.paginationLoop) {
      return { tools: tools.slice(0, pageSize || 2), nextCursor: 'loop-cursor' };
    }
    const cursor = params.cursor;
    let start = 0;
    if (cursor) {
      try {
        start = Number(Buffer.from(cursor, 'base64').toString('utf8'));
      } catch {
        start = 0;
      }
    }
    const size = pageSize > 0 ? pageSize : tools.length;
    const page = tools.slice(start, start + size);
    const result = { tools: page };
    if (start + size < tools.length) {
      result.nextCursor = Buffer.from(String(start + size)).toString('base64');
    }
    if (defects.duplicateToolNames && start === 0 && tools.length > 0) {
      result.tools = [...page, { ...tools[0] }];
    }
    return result;
  }

  async function callTool(id, params) {
    const name = params.name;
    const args = params.arguments || {};
    const tool = tools.find((item) => item.name === name);
    if (defects.crashOnConcurrency) {
      inFlight += 1;
      if (inFlight >= 2) {
        process.exit(1);
      }
    }
    try {
      await callToolInner(id, name, args, tool, params);
    } finally {
      if (defects.crashOnConcurrency) inFlight -= 1;
    }
  }

  async function callToolInner(id, name, args, tool, params) {
    if (!tool) {
      if (defects.unknownToolSuccess) {
        deliver(id, textResult('unknown tool accepted'));
      } else {
        sendError(id, -32602, `Tool not found: ${name}`);
      }
      return;
    }

    const count = (state.callCounts.get(name) || 0) + 1;
    state.callCounts.set(name, count);
    state.totalCalls += 1;

    if (tool.validate !== false) {
      const errors = validateValue(tool.inputSchema || {}, args, { root: tool.inputSchema || {} });
      if (errors.length > 0) {
        deliver(id, {
          content: [{ type: 'text', text: `Input validation error: ${errors.slice(0, 3).map((error) => `${error.path} ${error.message}`).join('; ')}` }],
          isError: true,
        });
        return;
      }
    }

    if (tool.crashAfterCalls && count >= tool.crashAfterCalls) {
      process.exit(1);
    }
    if (tool.hang) {
      return;
    }
    if (tool.delayMs) await new Promise((resolve) => setTimeout(resolve, tool.delayMs));

    const progressToken = params._meta?.progressToken;
    if (progressToken !== undefined && (tool.progress || defects.progress)) {
      const values = defects.invalidProgress ? [2, 1] : [1, 2];
      for (const progress of values) {
        send({
          jsonrpc: '2.0',
          method: 'notifications/progress',
          params: {
            progressToken: defects.progressTokenMismatch ? `${progressToken}-wrong` : progressToken,
            progress,
            total: 2,
          },
        });
      }
    }

    let result;
    try {
      result = await tool.handler(args, { state, workspace, root, count });
    } catch (error) {
      if (tool.protocolError || defects.protocolErrorOnDomain) {
        sendError(id, -32603, error.message || 'tool failure', { stack: 'internal' });
        return;
      }
      result = errorResult(error.message || 'tool failure');
    }

    if (result === undefined) result = textResult('ok');
    if (typeof result === 'string') {
      result = tool.bareString || defects.bareString ? result : textResult(result);
    }
    if (tool.emptyErrorContent) result = { content: [], isError: true };
    if (tool.noTextError) result = { content: [{ type: 'image', data: 'AAAA', mimeType: 'image/png' }], isError: true };
    if (tool.shapeDrift && count % 2 === 1) {
      result = { ...result, extra: { call: count } };
    }
    if (defects.badStructuredContent && tool.outputSchema && result && typeof result === 'object') {
      if (result.structuredContent === undefined) result = { ...result, structuredContent: 'not-an-object' };
      else result = { ...result, structuredContent: 'not-an-object' };
    }
    if (tool.outputSchema && result && typeof result === 'object' && result.structuredContent === undefined && tool.structuredContent) {
      result = { ...result, structuredContent: tool.structuredContent };
    }
    if (tool.outputSchema && result && typeof result === 'object' && !result.structuredContent) {
      result = { ...result, structuredContent: { content: state.totalCalls } };
    }
    deliver(id, result);
  }
}

export function httpGet(url) {
  return new Promise((resolve) => {
    const request = http.get(url, (response) => {
      response.resume();
      response.on('end', resolve);
    });
    request.on('error', resolve);
    request.setTimeout(1500, () => {
      request.destroy();
      resolve();
    });
  });
}
