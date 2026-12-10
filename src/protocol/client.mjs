import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { JsonRpcError, JsonRpcPeer, TimeoutError, TransportClosedError } from './jsonrpc.mjs';
import { StdioTransport } from './stdio.mjs';
import { HttpTransport } from './http.mjs';
import { estimateTokens } from '../util/token.mjs';

export const KNOWN_PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05', '2024-10-07'];
export const CLIENT_INFO = { name: 'mcp-probe', version: '0.1.0' };

export class McpClient {
  constructor({ server, projectRoot, workspace, sandboxRoot, logger = console, defaults = {} }) {
    this.server = server;
    this.projectRoot = projectRoot;
    this.workspace = workspace;
    this.sandboxRoot = sandboxRoot || workspace;
    this.logger = logger;
    this.defaults = defaults;
    this.transport = null;
    this.peer = null;
    this.initialize = null;
    this.protocolVersion = null;
    this.initIssues = [];
    this.initAttempts = [];
    this.initMs = null;
    this.serverInfo = null;
    this.capabilities = {};
    this.notifications = [];
    this.serverRequests = [];
    this.protocolEvents = [];
    this.exited = null;
    this.connected = false;
  }

  createTransport() {
    const onMessage = (message) => {
      try {
        this.peer.handleMessage(message);
      } catch (error) {
        this.protocolEvents.push({ type: 'peer-handler-error', message: error.message, at: Date.now() });
      }
    };
    const onEvent = (event) => this.handleTransportEvent(event);

    if (this.server.transport === 'http') {
      return new HttpTransport({
        url: this.server.url,
        headers: this.server.headers,
        onMessage,
        onEvent,
        timeoutMs: this.server.timeoutMs || this.defaults.timeoutMs || 15000,
      });
    }

    return new StdioTransport({
      command: this.server.command,
      args: this.server.args,
      cwd: this.server.cwd,
      env: this.server.env,
      onMessage,
      onEvent,
    });
  }

  handleTransportEvent(event) {
    event.at = event.at || Date.now();
    this.protocolEvents.push(event);
    if (this.protocolEvents.length > 300) this.protocolEvents.shift();

    if (event.type === 'exit') {
      this.exited = event;
      if (this.peer) this.peer.close(new TransportClosedError(`Server exited with code ${event.code}`));
    }

    if (event.type === 'spawn-error') {
      this.logger.error?.(`[mcp-probe] spawn failed for ${this.server.id}: ${event.message}`);
      if (this.peer) this.peer.close(new TransportClosedError(event.message));
    }
  }

  handleServerRequest(method) {
    switch (method) {
      case 'ping':
        return {};
      case 'roots/list':
        return {
          roots: [{ uri: pathToFileURL(path.resolve(this.sandboxRoot)).href, name: 'mcp-probe-sandbox' }],
        };
      case 'sampling/createMessage':
        return {
          role: 'assistant',
          content: { type: 'text', text: 'mcp-probe: sampling request acknowledged' },
          model: 'mcp-probe-stub',
          stopReason: 'endTurn',
        };
      case 'elicitation/create':
        return { action: 'decline' };
      default:
        throw new JsonRpcError(-32601, `Method not found: ${method}`);
    }
  }

  handleNotification(method, params) {
    this.notifications.push({ method, params, at: Date.now() });
    if (this.notifications.length > 500) this.notifications.shift();
    if (method === 'notifications/tools/list_changed') this.toolsChanged = true;
  }

  async connect() {
    const requested = [this.server.protocolVersion, ...KNOWN_PROTOCOLS].filter(Boolean);
    const candidates = [...new Set(requested)];
    const connectTimeout = this.server.connectTimeoutMs || this.defaults.connectTimeoutMs || 20000;
    const startedAt = Date.now();

    for (const protocolVersion of candidates) {
      const attempt = { protocolVersion, ok: false, error: null };
      this.initAttempts.push(attempt);
      try {
        await this.openTransport();
        const params = {
          protocolVersion,
          capabilities: {
            roots: { listChanged: true },
            sampling: {},
            elicitation: {},
          },
          clientInfo: CLIENT_INFO,
        };
        const result = await this.peer.request('initialize', params, { timeoutMs: connectTimeout });
        attempt.ok = true;
        attempt.resultVersion = result && result.protocolVersion;
        this.initialize = result;
        this.protocolVersion = result && result.protocolVersion ? result.protocolVersion : protocolVersion;
        this.serverInfo = (result && result.serverInfo) || null;
        this.capabilities = (result && result.capabilities) || {};
        this.initIssues = this.validateInitialize(result);
        this.transport.setProtocolVersion?.(this.protocolVersion);
        await this.peer.notify('notifications/initialized');
        this.connected = true;
        this.initMs = Date.now() - startedAt;
        this.transport?.stats && (this.transport.stats.initMs = this.initMs);
        return this;
      } catch (error) {
        attempt.error = describeError(error);
        await this.teardown();
        if (!isUnsupportedProtocolError(error)) {
          error.initAttempts = this.initAttempts;
          throw error;
        }
      }
    }

    const error = new Error(`No compatible protocol version. Tried: ${candidates.join(', ')}`);
    error.initAttempts = this.initAttempts;
    throw error;
  }

  async openTransport() {
    this.transport = this.createTransport();
    await this.transport.start();
    this.peer = new JsonRpcPeer({
      send: (message) => this.transport.send(message),
      onRequest: (method) => this.handleServerRequest(method),
      onNotification: (method, params) => this.handleNotification(method, params),
      onEvent: (event) => {
        this.protocolEvents.push(event);
      },
      defaultTimeoutMs: this.server.timeoutMs || this.defaults.timeoutMs || 10000,
    });
  }

  validateInitialize(result) {
    const issues = [];
    if (!result || typeof result !== 'object') {
      issues.push('initialize result is not an object');
      return issues;
    }
    if (typeof result.protocolVersion !== 'string' || !result.protocolVersion) {
      issues.push('initialize result is missing a string protocolVersion');
    }
    if (!result.capabilities || typeof result.capabilities !== 'object') {
      issues.push('initialize result is missing a capabilities object');
    } else {
      for (const key of ['tools', 'resources', 'prompts', 'logging', 'completions']) {
        if (result.capabilities[key] !== undefined && (typeof result.capabilities[key] !== 'object' || result.capabilities[key] === null)) {
          issues.push(`capabilities.${key} is not an object`);
        }
      }
    }
    if (!result.serverInfo || typeof result.serverInfo !== 'object') {
      issues.push('initialize result is missing serverInfo');
    } else {
      if (typeof result.serverInfo.name !== 'string' || !result.serverInfo.name) issues.push('serverInfo.name is missing');
      if (typeof result.serverInfo.version !== 'string' || !result.serverInfo.version) issues.push('serverInfo.version is missing');
    }
    return issues;
  }

  async request(method, params, options = {}) {
    const startedAt = Date.now();
    const { id, promise } = this.peer.requestTracked(method, params, options);
    try {
      const result = await promise;
      return { ok: true, id, result, ms: Date.now() - startedAt, bytes: byteSize(result), tokens: estimateTokens(JSON.stringify(result ?? null)) };
    } catch (error) {
      return { ok: false, id, error: describeError(error), ms: Date.now() - startedAt, bytes: 0, tokens: 0 };
    }
  }

  async callTool(name, args, options = {}) {
    const notifyStart = this.notifications.length;
    const params = { name, arguments: args ?? {} };
    if (options.progressToken !== undefined) {
      params._meta = { ...(options.meta || {}), progressToken: options.progressToken };
    } else if (options.meta) {
      params._meta = options.meta;
    }
    const response = await this.request('tools/call', params, options);
    response.notifications = this.notifications.slice(notifyStart);
    response.tool = name;
    response.args = args;
    return response;
  }

  callToolTracked(name, args, options = {}) {
    const params = { name, arguments: args ?? {} };
    if (options.progressToken !== undefined) params._meta = { progressToken: options.progressToken };
    const startedAt = Date.now();
    const { id, promise } = this.peer.requestTracked('tools/call', params, options);
    return {
      id,
      startedAt,
      promise: promise.then(
        (result) => ({ ok: true, id, result, ms: Date.now() - startedAt, bytes: byteSize(result), tokens: estimateTokens(JSON.stringify(result ?? null)) }),
        (error) => ({ ok: false, id, error: describeError(error), ms: Date.now() - startedAt, bytes: 0, tokens: 0 }),
      ),
    };
  }

  async listTools(options = {}) {
    return this.paginate('tools/list', 'tools', options);
  }

  async listResources(options = {}) {
    return this.paginate('resources/list', 'resources', options);
  }

  async listResourceTemplates(options = {}) {
    return this.paginate('resources/templates/list', 'resourceTemplates', options);
  }

  async listPrompts(options = {}) {
    return this.paginate('prompts/list', 'prompts', options);
  }

  async paginate(method, key, { maxPages = 20, timeoutMs } = {}) {
    const items = [];
    const pages = [];
    const seenCursors = new Set();
    let cursor;
    let cursorLoop = false;
    let duplicates = [];
    let error = null;
    let bytes = 0;
    let page = 0;

    while (page < maxPages) {
      const params = cursor ? { cursor } : {};
      const response = await this.request(method, params, { timeoutMs });
      bytes += response.bytes;
      if (!response.ok) {
        error = response.error;
        break;
      }
      const result = response.result;
      const pageItems = result && Array.isArray(result[key]) ? result[key] : [];
      if (!result || !Array.isArray(result[key])) {
        error = describeError(new Error(`Invalid ${method} result: missing "${key}" array`));
        pages.push({ count: 0, invalid: true });
        break;
      }
      pages.push({ count: pageItems.length, cursor: result.nextCursor || null });
      items.push(...pageItems);
      const next = result.nextCursor;
      if (!next) break;
      if (typeof next !== 'string') {
        error = describeError(new Error(`${method} returned a non-string nextCursor`));
        break;
      }
      if (seenCursors.has(next)) {
        cursorLoop = true;
        break;
      }
      seenCursors.add(next);
      cursor = next;
      page += 1;
    }

    if (page >= maxPages) cursorLoop = true;
    const names = items.map((item) => item && item.name).filter(Boolean);
    const seen = new Set();
    for (const name of names) {
      if (seen.has(name)) duplicates.push(name);
      seen.add(name);
    }

    return { ok: !error, items, pages, bytes, cursorLoop, duplicates: [...new Set(duplicates)], error, pageCount: pages.length };
  }

  async readResource(uri, options = {}) {
    return this.request('resources/read', { uri }, options);
  }

  async getPrompt(name, args, options = {}) {
    const params = { name };
    if (args && Object.keys(args).length > 0) params.arguments = args;
    return this.request('prompts/get', params, options);
  }

  async ping(options = {}) {
    return this.request('ping', undefined, options);
  }

  async cancel(requestId, reason = 'mcp-probe cancellation probe') {
    return this.peer.notify('notifications/cancelled', { requestId, reason });
  }

  rawSend(line) {
    if (!this.transport || typeof this.transport.sendRaw !== 'function') {
      throw new Error('Transport does not support raw writes');
    }
    return this.transport.sendRaw(line);
  }

  async shutdown({ graceMs = 5000 } = {}) {
    if (!this.transport) return { exited: true, graceful: true, durationMs: 0, exitInfo: null, killed: false };
    const result = await this.transport.close({ graceMs });
    const exited = Boolean(result?.exitInfo) || !this.transport.isAlive?.();
    return {
      exited,
      graceful: result?.graceful !== false && exited,
      durationMs: result?.durationMs ?? 0,
      exitInfo: result?.exitInfo || null,
      killed: Boolean(result?.killed),
    };
  }

  async teardown() {
    try {
      if (this.peer) this.peer.close(new TransportClosedError('Client teardown'));
    } catch {
      // ignore
    }
    try {
      if (this.transport) await this.transport.close({ graceMs: 1000 });
    } catch {
      // ignore
    }
    this.peer = null;
    this.transport = null;
  }
}

function byteSize(value) {
  return Buffer.byteLength(JSON.stringify(value ?? null), 'utf8');
}

function describeError(error) {
  if (!error) return { name: 'Error', message: 'unknown error' };
  return {
    name: error.name || 'Error',
    message: error.message || String(error),
    code: error.code,
    data: error.data,
    timeout: error instanceof TimeoutError || error.code === 'TIMEOUT',
  };
}

function isUnsupportedProtocolError(error) {
  const text = `${error?.message || ''} ${JSON.stringify(error?.data || '')}`;
  return /unsupported protocol version|protocol version .*not supported/i.test(text);
}
