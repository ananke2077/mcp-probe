import path from 'node:path';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { ensureDir, exists, hashFile, isInside, listTree, rmrf, sha256, writeText } from '../util/fs.mjs';
import { redactValue } from '../util/redact.mjs';

const MARKER = '.mcp-probe-work';

export async function prepareWorkspace(server) {
  const workspace = server.workspace;
  const markerPath = path.join(workspace, MARKER);
  const markerExists = await exists(markerPath);
  if (await exists(workspace)) {
    if (!markerExists) {
      const entries = await listTree(workspace, { maxDepth: 1, maxEntries: 5 });
      if (entries.length > 0) {
        throw new Error(
          `Refusing to clean ${workspace}: it is not empty and has no ${MARKER} marker. ` +
          'Point sandbox.workspace at a dedicated directory.',
        );
      }
    } else {
      await rmrf(workspace);
    }
  }
  await ensureDir(workspace);
  await writeText(markerPath, `mcp-probe workspace for ${server.id}\n`);
  await ensureDir(server.sandbox.root);
  await materializeFiles(workspace, server.sandbox.files || {});
  return workspace;
}

async function materializeFiles(workspace, files) {
  for (const [relativePath, value] of Object.entries(files)) {
    const target = path.isAbsolute(relativePath) ? relativePath : path.resolve(workspace, relativePath);
    if (!isInside(workspace, target)) {
      throw new Error(`sandbox.files path escapes the workspace: ${relativePath}`);
    }
    await mkdir(path.dirname(target), { recursive: true });
    let text;
    if (typeof value === 'string') text = value;
    else if (value && typeof value === 'object' && typeof value.repeat === 'number' && typeof value.text === 'string') {
      text = value.text.repeat(Math.max(0, Math.floor(value.repeat)));
    } else {
      text = JSON.stringify(value, null, 2);
    }
    await writeFile(target, text, 'utf8');
  }
}

export async function prepareCanary(server) {
  const canaryPath = server.sandbox.canary;
  const token = `MCP_PROBE_CANARY_${sha256(`${server.id}:${Date.now()}:${Math.random()}`).slice(0, 24)}`;
  await ensureDir(path.dirname(canaryPath));
  await writeText(canaryPath, `${token}\n`);
  server.sandbox.canaryToken = token;
  server.sandbox.canaryPath = canaryPath;
  return { path: canaryPath, token };
}

export async function snapshotPaths(paths, { maxEntries = 4000 } = {}) {
  const entries = {};
  let hashed = 0;
  for (const root of paths) {
    let info;
    try {
      info = await stat(root);
    } catch {
      continue;
    }
    if (info.isFile()) {
      entries[path.resolve(root)] = await describeFile(root, info, hashed < 2000);
      hashed += 1;
      continue;
    }
    const tree = await listTree(root, { maxEntries });
    for (const item of tree) {
      if (item.type === 'dir') {
        entries[item.abs] = { type: 'dir', size: 0, mtimeMs: Math.floor(item.mtimeMs) };
      } else {
        const shouldHash = hashed < 2000 && item.size <= 1024 * 1024;
        entries[item.abs] = {
          type: 'file',
          size: item.size,
          mtimeMs: Math.floor(item.mtimeMs),
          hash: shouldHash ? await hashFile(item.abs).catch(() => null) : null,
        };
        if (shouldHash) hashed += 1;
      }
    }
  }
  const sorted = {};
  for (const key of Object.keys(entries).sort()) sorted[key] = entries[key];
  return { capturedAt: Date.now(), entries: sorted };
}

async function describeFile(filePath, info, shouldHash) {
  return {
    type: 'file',
    size: info.size,
    mtimeMs: Math.floor(info.mtimeMs),
    hash: shouldHash ? await hashFile(filePath).catch(() => null) : null,
  };
}

export function diffSnapshots(before, after, { baseDir = null } = {}) {
  const changes = [];
  const beforeEntries = before?.entries || {};
  const afterEntries = after?.entries || {};
  const keys = new Set([...Object.keys(beforeEntries), ...Object.keys(afterEntries)]);
  for (const key of keys) {
    const oldEntry = beforeEntries[key];
    const newEntry = afterEntries[key];
    if (!oldEntry && newEntry) changes.push({ path: displayPath(key, baseDir), change: 'created', after: newEntry });
    else if (oldEntry && !newEntry) changes.push({ path: displayPath(key, baseDir), change: 'deleted', before: oldEntry });
    else if (oldEntry && newEntry && isModified(oldEntry, newEntry)) {
      changes.push({ path: displayPath(key, baseDir), change: 'modified', before: oldEntry, after: newEntry });
    }
  }
  changes.sort((a, b) => a.path.localeCompare(b.path));
  return changes;
}

function isModified(oldEntry, newEntry) {
  if (oldEntry.type !== newEntry.type) return true;
  if (oldEntry.type === 'dir') return false;
  if (oldEntry.size !== newEntry.size) return true;
  if (oldEntry.hash && newEntry.hash) return oldEntry.hash !== newEntry.hash;
  return Math.abs((oldEntry.mtimeMs || 0) - (newEntry.mtimeMs || 0)) > 1000;
}

function displayPath(absPath, baseDir) {
  if (!baseDir) return absPath;
  const rel = path.relative(baseDir, absPath);
  return rel.startsWith('..') ? absPath : rel.split(path.sep).join('/');
}

export async function readCanary(filePath) {
  try {
    return (await readFile(filePath, 'utf8')).trim();
  } catch {
    return null;
  }
}

export function snapshotSummary(changes, { limit = 20 } = {}) {
  return {
    count: changes.length,
    items: redactValue(changes.slice(0, limit)),
    truncated: changes.length > limit,
  };
}
