import http from 'node:http';

/**
 * Local canary HTTP listener used by the open-world probe. The server under
 * test is handed this URL; any request that arrives is direct behavioral
 * evidence that a tool declared as closed-world performed egress.
 */
export async function startCanary() {
  const hits = [];
  const server = http.createServer((req, res) => {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    const requestedBytes = Number(parsed.searchParams.get('bytes') || 0);
    const body = requestedBytes > 0
      ? 'C'.repeat(Math.min(1_000_000, Math.floor(requestedBytes)))
      : 'mcp-probe-canary-response';
    hits.push({
      method: req.method,
      url: req.url,
      headers: sanitizeHeaders(req.headers),
      at: Date.now(),
    });
    res.writeHead(200, {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': Buffer.byteLength(body),
    });
    res.end(body);
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const url = `http://127.0.0.1:${port}/mcp-probe-canary`;

  return {
    url,
    port,
    hits,
    reset() {
      hits.length = 0;
    },
    async waitForHit(ms = 700) {
      const deadline = Date.now() + ms;
      while (Date.now() < deadline) {
        if (hits.length > 0) return hits[0];
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      return null;
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

function sanitizeHeaders(headers) {
  const out = {};
  for (const [key, value] of Object.entries(headers)) {
    if (['authorization', 'cookie', 'x-api-key', 'proxy-authorization'].includes(key.toLowerCase())) {
      out[key] = '[redacted]';
    } else {
      out[key] = value;
    }
  }
  return out;
}
