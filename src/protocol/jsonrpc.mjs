export class JsonRpcError extends Error {
  constructor(code, message, data) {
    super(message || `JSON-RPC error ${code}`);
    this.name = 'JsonRpcError';
    this.code = code;
    this.data = data;
  }
}

export class TimeoutError extends Error {
  constructor(ms, method) {
    super(`Request timed out after ${ms}ms: ${method}`);
    this.name = 'TimeoutError';
    this.code = 'TIMEOUT';
    this.method = method;
    this.timeoutMs = ms;
  }
}

export class TransportClosedError extends Error {
  constructor(message = 'Transport closed before the request completed') {
    super(message);
    this.name = 'TransportClosedError';
    this.code = 'TRANSPORT_CLOSED';
  }
}

/**
 * Minimal JSON-RPC 2.0 peer used by the MCP client. It owns request ids,
 * dispatches server-to-client requests, and records protocol anomalies instead
 * of throwing them into the caller's control flow.
 */
export class JsonRpcPeer {
  constructor({ send, onRequest, onNotification, onEvent, defaultTimeoutMs = 10000 }) {
    this.send = send;
    this.onRequest = onRequest || (async () => {
      throw new JsonRpcError(-32601, 'Method not found');
    });
    this.onNotification = onNotification || (() => {});
    this.onEvent = onEvent || (() => {});
    this.defaultTimeoutMs = defaultTimeoutMs;
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
    this.closed = false;
    this.stats = { requestsSent: 0, responsesReceived: 0, notificationsSent: 0, notificationsReceived: 0, serverRequests: 0, anomalies: 0 };
  }

  record(type, detail = {}) {
    this.stats.anomalies += 1;
    const event = { type, at: Date.now(), ...detail };
    this.events.push(event);
    if (this.events.length > 300) this.events.shift();
    this.onEvent(event);
    return event;
  }

  async request(method, params, options = {}) {
    return (await this.requestTracked(method, params, options)).promise;
  }

  requestTracked(method, params, { timeoutMs = this.defaultTimeoutMs } = {}) {
    if (this.closed) {
      return { id: null, promise: Promise.reject(new TransportClosedError()) };
    }
    const id = this.nextId++;
    const message = { jsonrpc: '2.0', id, method };
    if (params !== undefined) message.params = params;

    let timer;
    const promise = new Promise((resolve, reject) => {
      const entry = {
        method,
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      };
      this.pending.set(id, entry);

      if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
        timer = setTimeout(() => {
          if (!this.pending.has(id)) return;
          this.pending.delete(id);
          entry.reject(new TimeoutError(timeoutMs, method));
        }, timeoutMs);
      }

      try {
        const sent = this.send(message);
        this.stats.requestsSent += 1;
        if (sent && typeof sent.catch === 'function') {
          sent.catch((error) => {
            if (!this.pending.has(id)) return;
            this.pending.delete(id);
            entry.reject(error);
          });
        }
      } catch (error) {
        this.pending.delete(id);
        entry.reject(error);
      }
    });

    return { id, promise };
  }

  notify(method, params) {
    if (this.closed) return Promise.resolve();
    const message = { jsonrpc: '2.0', method };
    if (params !== undefined) message.params = params;
    this.stats.notificationsSent += 1;
    return Promise.resolve(this.send(message));
  }

  handleMessage(message) {
    if (Array.isArray(message)) {
      for (const item of message) this.handleMessage(item);
      return;
    }
    if (!message || typeof message !== 'object') {
      this.record('invalid-message', { messageType: typeof message });
      return;
    }
    const hasId = Object.prototype.hasOwnProperty.call(message, 'id');

    if (typeof message.method === 'string') {
      if (hasId && message.id !== null) {
        this.stats.serverRequests += 1;
        this.handleServerRequest(message);
      } else {
        this.stats.notificationsReceived += 1;
        try {
          this.onNotification(message.method, message.params || {}, message);
        } catch (error) {
          this.record('notification-handler-error', { method: message.method, error: error.message });
        }
      }
      return;
    }

    if (hasId) {
      if (message.id === null) {
        this.record('response-with-null-id', { payload: summarize(message) });
        return;
      }
      const entry = this.pending.get(message.id);
      if (!entry) {
        this.record('unknown-response-id', { id: message.id, payload: summarize(message) });
        return;
      }
      this.pending.delete(message.id);
      this.stats.responsesReceived += 1;
      if (message.error) {
        entry.reject(new JsonRpcError(message.error.code, message.error.message, message.error.data));
      } else {
        entry.resolve(message.result);
      }
      return;
    }

    this.record('invalid-message', { payload: summarize(message) });
  }

  async handleServerRequest(message) {
    try {
      const result = await this.onRequest(message.method, message.params || {}, message);
      this.send({ jsonrpc: '2.0', id: message.id, result: result ?? {} });
    } catch (error) {
      const code = error instanceof JsonRpcError ? error.code : -32603;
      this.send({
        jsonrpc: '2.0',
        id: message.id,
        error: { code, message: error.message || 'Internal error' },
      });
    }
  }

  rejectAll(error) {
    for (const [id, entry] of this.pending) {
      this.pending.delete(id);
      entry.reject(error);
    }
  }

  close(error = new TransportClosedError()) {
    this.closed = true;
    this.rejectAll(error);
  }
}

function summarize(message) {
  const text = JSON.stringify(message);
  return text.length > 600 ? `${text.slice(0, 600)}…` : text;
}
