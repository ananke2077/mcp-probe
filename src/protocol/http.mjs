/**
 * Streamable HTTP transport (2025-11-25). It supports the common case where a
 * POST returns either a single JSON-RPC response or an SSE stream that carries
 * one or more messages. Long-lived GET streams are out of scope; server-to-client
 * requests arriving inside an SSE response are still handled by the peer.
 */
export class HttpTransport {
  constructor({ url, headers = {}, onMessage, onEvent, timeoutMs = 15000 } = {}) {
    this.url = url;
    this.headers = headers;
    this.onMessage = onMessage || (() => {});
    this.onEvent = onEvent || (() => {});
    this.timeoutMs = timeoutMs;
    this.sessionId = null;
    this.protocolVersion = null;
    this.aborters = new Set();
    this.closed = false;
    this.stats = { bytesIn: 0, bytesOut: 0, posts: 0, sseMessages: 0 };
  }

  async start() {
    return this;
  }

  async send(message) {
    if (this.closed) throw new Error('Transport is closed');
    const controller = new AbortController();
    this.aborters.add(controller);
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const body = JSON.stringify(message);
    this.stats.bytesOut += Buffer.byteLength(body);
    this.stats.posts += 1;

    const headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...this.headers,
    };
    if (this.sessionId) headers['mcp-session-id'] = this.sessionId;
    if (this.protocolVersion) headers['mcp-protocol-version'] = this.protocolVersion;

    try {
      const response = await fetch(this.url, {
        method: 'POST',
        headers,
        body,
        signal: controller.signal,
      });
      const sessionId = response.headers.get('mcp-session-id');
      if (sessionId) this.sessionId = sessionId;

      if (response.status === 202 || response.status === 204) return;

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`HTTP ${response.status} from ${this.url}: ${text.slice(0, 300)}`);
      }

      const text = await response.text();
      this.stats.bytesIn += Buffer.byteLength(text);
      const contentType = (response.headers.get('content-type') || '').toLowerCase();

      if (contentType.includes('text/event-stream')) {
        const messages = parseSseText(text);
        this.stats.sseMessages += messages.length;
        for (const payload of messages) this.dispatch(payload);
      } else if (text.trim()) {
        let parsed;
        try {
          parsed = JSON.parse(text);
        } catch (error) {
          this.onEvent({ type: 'invalid-http-body', message: error.message, body: text.slice(0, 500) });
          return;
        }
        this.dispatch(parsed);
      }
    } catch (error) {
      if (error.name === 'AbortError') throw new Error(`HTTP request timed out after ${this.timeoutMs}ms`);
      throw error;
    } finally {
      clearTimeout(timer);
      this.aborters.delete(controller);
    }
  }

  dispatch(payload) {
    if (Array.isArray(payload)) {
      for (const item of payload) this.dispatch(item);
      return;
    }
    this.onMessage(payload);
  }

  setProtocolVersion(version) {
    this.protocolVersion = version;
  }

  async close() {
    this.closed = true;
    for (const controller of this.aborters) {
      try {
        controller.abort();
      } catch {
        // ignore
      }
    }
    this.aborters.clear();
  }
}

export function parseSseText(text) {
  const messages = [];
  const blocks = text.replace(/\r\n/g, '\n').split('\n\n');
  for (const block of blocks) {
    const dataLines = [];
    for (const line of block.split('\n')) {
      if (line.startsWith(':')) continue;
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).replace(/^ /, ''));
      }
    }
    if (dataLines.length === 0) continue;
    const data = dataLines.join('\n').trim();
    if (!data || data === '[DONE]') continue;
    try {
      messages.push(JSON.parse(data));
    } catch {
      // A non-JSON SSE data frame is not a JSON-RPC message; ignore it.
    }
  }
  return messages;
}
