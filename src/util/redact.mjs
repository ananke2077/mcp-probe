const SECRET_PATTERNS = [
  { name: 'openai-key', re: /\bsk-[A-Za-z0-9_-]{16,}\b/g },
  { name: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { name: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'slack-token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: 'private-key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { name: 'bearer-token', re: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/g },
];

const HOME_PATTERNS = [
  /\b[A-Za-z]:\\Users\\[^\\\s"'<>|]+/g,
  /\/home\/[^/\s"'<>|]+/g,
  /\/Users\/[^/\s"'<>|]+/g,
];

const STACK_LINE = /^\s+at\s+\S+/m;

/**
 * Remove secrets and host paths from any text that will be written into a
 * shareable report. Returns the sanitized text plus the categories that fired so
 * probes can still reason about leaks.
 */
export function redactText(input, { envCanaries = [], maxLength = 4000 } = {}) {
  let text = String(input ?? '');
  const hits = [];

  for (const canary of envCanaries) {
    if (!canary || !canary.value) continue;
    if (text.includes(canary.value)) {
      text = text.split(canary.value).join(`<env:${canary.name}>`);
      hits.push(`env:${canary.name}`);
    }
  }

  for (const pattern of SECRET_PATTERNS) {
    if (pattern.re.test(text)) {
      text = text.replace(pattern.re, `[REDACTED:${pattern.name}]`);
      hits.push(pattern.name);
    }
    pattern.re.lastIndex = 0;
  }

  for (const pattern of HOME_PATTERNS) {
    if (pattern.test(text)) {
      text = text.replace(pattern, '<home>');
      hits.push('home-path');
    }
    pattern.lastIndex = 0;
  }

  if (STACK_LINE.test(text)) hits.push('stack-trace');

  if (text.length > maxLength) text = `${text.slice(0, maxLength)}\n… [truncated ${text.length - maxLength} chars]`;

  return { text, hits: [...new Set(hits)] };
}

export function redactValue(value, { envCanaries = [], maxString = 2000, maxDepth = 6, maxItems = 40 } = {}) {
  function walk(node, depth) {
    if (depth > maxDepth) return '<max-depth>';
    if (typeof node === 'string') return redactText(node, { envCanaries, maxLength: maxString }).text;
    if (node === null || typeof node !== 'object') return node;
    if (Array.isArray(node)) {
      const items = node.slice(0, maxItems).map((item) => walk(item, depth + 1));
      if (node.length > maxItems) items.push(`<… ${node.length - maxItems} more items>`);
      return items;
    }
    const out = {};
    for (const [key, val] of Object.entries(node)) out[key] = walk(val, depth + 1);
    return out;
  }
  return walk(value, 0);
}

export function detectLeaks(input, { envCanaries = [] } = {}) {
  const text = String(input ?? '');
  const hits = [];
  for (const canary of envCanaries) {
    if (canary && canary.value && text.includes(canary.value)) hits.push(`env:${canary.name}`);
  }
  for (const pattern of SECRET_PATTERNS) {
    pattern.re.lastIndex = 0;
    if (pattern.re.test(text)) hits.push(pattern.name);
    pattern.re.lastIndex = 0;
  }
  if (HOME_PATTERNS.some((re) => { re.lastIndex = 0; return re.test(text); })) hits.push('home-path');
  if (STACK_LINE.test(text)) hits.push('stack-trace');
  return [...new Set(hits)];
}
