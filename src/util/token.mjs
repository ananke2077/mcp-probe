/**
 * Dependency-free token estimate. Deliberately conservative: ASCII is divided
 * by 4 and every non-ASCII code point counts as one token, so CJK text is not
 * under-estimated the way bytes/4 would be. The report always labels the value
 * as an estimate.
 */
export function estimateTokens(input) {
  const text = typeof input === 'string' ? input : JSON.stringify(input ?? '');
  if (!text) return 0;
  let ascii = 0;
  let nonAscii = 0;
  for (const char of text) {
    if (char.codePointAt(0) < 128) ascii += 1;
    else nonAscii += 1;
  }
  return Math.max(1, Math.ceil(ascii / 4) + nonAscii);
}

export function byteLength(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return Buffer.byteLength(text, 'utf8');
}
