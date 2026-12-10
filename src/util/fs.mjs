import { mkdir, readFile, writeFile, rm, stat, readdir, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

export async function ensureDir(dir) {
  await mkdir(dir, { recursive: true });
  return dir;
}

export async function exists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

export async function readJson(target) {
  const text = (await readFile(target, 'utf8')).replace(/^\uFEFF/, '');
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`Invalid JSON in ${target}: ${error.message}`);
  }
}

export async function writeJson(target, value) {
  await ensureDir(path.dirname(target));
  await writeFile(target, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

export async function writeText(target, text) {
  await ensureDir(path.dirname(target));
  await writeFile(target, text, 'utf8');
}

export async function rmrf(target) {
  await rm(target, { recursive: true, force: true });
}

export async function fileSize(target) {
  try {
    const info = await stat(target);
    return info.size;
  } catch {
    return 0;
  }
}

export function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

export async function hashFile(target) {
  return sha256(await readFile(target));
}

export function toPosix(value) {
  return value.split(path.sep).join('/');
}

export function isInside(parent, child) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function safeFileName(value, fallback = 'item') {
  const cleaned = String(value).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

const DEFAULT_IGNORES = new Set(['node_modules', '.git', '.venv', '__pycache__', '.pnpm-store']);

/**
 * Iterative directory walk with hard limits so a runaway server workspace can
 * never stall the probe process.
 * @returns {Promise<Array<{rel:string, abs:string, type:'file'|'dir', size:number, mtimeMs:number}>>}
 */
export async function listTree(root, { maxDepth = 10, maxEntries = 5000, ignore = [] } = {}) {
  const ignores = new Set([...DEFAULT_IGNORES, ...ignore]);
  const out = [];
  const queue = [{ dir: root, depth: 0 }];
  while (queue.length > 0 && out.length < maxEntries) {
    const { dir, depth } = queue.shift();
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (out.length >= maxEntries) break;
      if (ignores.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      const rel = toPosix(path.relative(root, abs)) || entry.name;
      let info;
      try {
        info = await stat(abs);
      } catch {
        continue;
      }
      if (entry.isDirectory()) {
        out.push({ rel, abs, type: 'dir', size: 0, mtimeMs: info.mtimeMs });
        if (depth < maxDepth) queue.push({ dir: abs, depth: depth + 1 });
      } else if (entry.isFile()) {
        out.push({ rel, abs, type: 'file', size: info.size, mtimeMs: info.mtimeMs });
      }
    }
  }
  return out;
}

export async function readTextIfSmall(target, limit = 262144) {
  try {
    const info = await stat(target);
    if (info.size > limit) return null;
    return await readFile(target, 'utf8');
  } catch {
    return null;
  }
}
