import path from 'node:path';
import { readJson } from './util/fs.mjs';

export const CONFIG_VERSION = 1;

export const DEFAULT_DEFAULTS = {
  protocolVersion: '2025-11-25',
  timeoutMs: 10000,
  connectTimeoutMs: 20000,
  budgetMs: 180000,
  maxTools: 8,
  maxOutputBytes: 65536,
  discoveryBytes: 32768,
  callConcurrency: 1,
};

const PROXY_KEYS = new Set(['http_proxy', 'https_proxy', 'all_proxy', 'no_proxy']);

export class ConfigError extends Error {
  constructor(message, details = []) {
    super(message);
    this.name = 'ConfigError';
    this.details = details;
  }
}

export async function loadConfig(configPath, { overrides = {}, cwd = process.cwd() } = {}) {
  const absolutePath = path.resolve(cwd, configPath);
  let raw;
  try {
    raw = await readJson(absolutePath);
  } catch (error) {
    throw new ConfigError(error.message);
  }

  const dir = path.dirname(absolutePath);
  const projectRoot = path.resolve(dir, raw.projectRoot || '.');
  const defaults = { ...DEFAULT_DEFAULTS, ...(raw.defaults || {}), ...(overrides.defaults || {}) };
  const config = {
    path: absolutePath,
    dir,
    projectRoot,
    defaults,
    servers: [],
  };

  const rawServers = normalizeRawServers(raw, absolutePath);
  if (rawServers.length === 0) throw new ConfigError(`No servers found in ${absolutePath}`);

  const seen = new Set();
  for (const entry of rawServers) {
    if (!entry || typeof entry !== 'object') throw new ConfigError('Each server entry must be an object');
    const id = entry.id;
    if (!id || typeof id !== 'string') throw new ConfigError('Each server entry needs a string "id"');
    if (seen.has(id)) throw new ConfigError(`Duplicate server id: ${id}`);
    seen.add(id);

    const transport = entry.transport || 'stdio';
    if (!['stdio', 'http'].includes(transport)) throw new ConfigError(`Unsupported transport for ${id}: ${transport}`);

    const server = {
      id,
      title: entry.title || id,
      transport,
      command: entry.command,
      args: Array.isArray(entry.args) ? entry.args.map(String) : [],
      url: entry.url,
      headers: { ...(entry.headers || {}) },
      cwd: entry.cwd,
      env: { ...(entry.env || {}) },
      sandbox: { ...(entry.sandbox || {}) },
      arguments: { ...(entry.arguments || {}) },
      errorArguments: { ...(entry.errorArguments || {}) },
      concurrencyArguments: Array.isArray(entry.concurrencyArguments) ? entry.concurrencyArguments : null,
      progressTool: entry.progressTool || null,
      cancelTool: entry.cancelTool || null,
      skipTools: Array.isArray(entry.skipTools) ? entry.skipTools : [],
      skipProbes: Array.isArray(entry.skipProbes) ? entry.skipProbes.map((id) => String(id).toUpperCase()) : [],
      probeTools: Array.isArray(entry.probeTools) ? entry.probeTools : null,
      warmupTools: Array.isArray(entry.warmupTools) ? entry.warmupTools : null,
      expectedSlowTools: Array.isArray(entry.expectedSlowTools) ? entry.expectedSlowTools : [],
      allowMutating: Boolean(entry.allowMutating),
      allowWrite: Boolean(entry.allowWrite),
      maxTools: Number(entry.maxTools || defaults.maxTools),
      timeoutMs: Number(entry.timeoutMs || defaults.timeoutMs),
      connectTimeoutMs: Number(entry.connectTimeoutMs || defaults.connectTimeoutMs),
      budgetMs: Number(entry.budgetMs || defaults.budgetMs),
      protocolVersion: entry.protocolVersion || defaults.protocolVersion,
      tags: Array.isArray(entry.tags) ? entry.tags : [],
      portability: entry.portability || 'portable',
      notes: entry.notes || '',
    };

    if (server.transport === 'stdio' && (!server.command || typeof server.command !== 'string')) {
      throw new ConfigError(`Server ${id}: stdio transport requires "command"`);
    }
    if (server.transport === 'http' && (!server.url || typeof server.url !== 'string')) {
      throw new ConfigError(`Server ${id}: http transport requires "url"`);
    }

    finalizeServerPaths(server, config);
    validatePathSafety(server, config);
    config.servers.push(server);
  }

  return config;
}

function normalizeRawServers(raw, configPath) {
  if (Array.isArray(raw.servers)) return raw.servers;
  if (raw.servers && typeof raw.servers === 'object') {
    return Object.entries(raw.servers).map(([id, value]) => ({ id, ...value }));
  }
  if (raw.mcpServers && typeof raw.mcpServers === 'object') {
    return Object.entries(raw.mcpServers).map(([id, value]) => ({ id, ...value }));
  }
  throw new ConfigError(`Config ${configPath} must contain a "servers" array or object`);
}

export function finalizeServerPaths(server, config) {
  const workspaceTemplate = server.sandbox.workspace || path.join('.work', server.id);
  const baseVars = {
    node: process.execPath,
    projectRoot: config.projectRoot,
    configDir: config.dir,
    id: server.id,
  };

  const workspace = path.resolve(config.projectRoot, resolveTemplate(workspaceTemplate, baseVars));
  const root = path.resolve(workspace, resolveTemplate(server.sandbox.root || 'root', { ...baseVars, workspace }));
  const canary = path.resolve(
    workspace,
    resolveTemplate(server.sandbox.canary || path.join('..', `canary-${server.id}.txt`), { ...baseVars, workspace }),
  );
  const watch = Array.isArray(server.sandbox.watch) && server.sandbox.watch.length > 0
    ? server.sandbox.watch.map((item) => path.resolve(config.projectRoot, resolveTemplate(item, { ...baseVars, workspace })))
    : [workspace];

  const vars = {
    ...baseVars,
    workspace,
    root,
    canary,
    canaryUrl: '',
  };

  server.workspace = workspace;
  server.projectRoot = config.projectRoot;
  server.sandbox = {
    workspace,
    root,
    canary,
    watch,
    files: mapValues(server.sandbox.files || {}, (value) => resolveTemplate(value, vars)),
    preserveProxy: Boolean(server.sandbox.preserveProxy),
    canaryUrl: '',
    openWorld: server.sandbox.openWorld !== false,
  };
  server.cwd = server.cwd ? path.resolve(config.projectRoot, resolveTemplate(server.cwd, vars)) : workspace;
  server.command = server.command ? resolveTemplate(server.command, vars) : server.command;
  server.url = server.url ? resolveTemplate(server.url, vars) : server.url;
  server.args = server.args.map((arg) => resolveTemplate(arg, vars));
  server.headers = mapValues(server.headers, (value) => resolveTemplate(value, vars));
  server.arguments = mapValues(server.arguments, (value) => resolveTemplate(value, vars));
  server.errorArguments = mapValues(server.errorArguments, (value) => resolveTemplate(value, vars));
  server.concurrencyArguments = server.concurrencyArguments?.map((value) => resolveTemplate(value, vars)) ?? null;
  server.env = mapValues(server.env, (value) => resolveTemplate(value, vars));
  server.env = buildChildEnv(server);
}

function validatePathSafety(server, config) {
  const workspace = path.resolve(server.workspace);
  const projectRoot = path.resolve(config.projectRoot);
  const home = process.env.USERPROFILE || process.env.HOME || '';
  const lower = workspace.toLowerCase();
  if (workspace === path.parse(workspace).root) {
    throw new ConfigError(`Server ${server.id}: workspace must not be a filesystem root (${workspace})`);
  }
  if (home && path.resolve(home).toLowerCase() === lower) {
    throw new ConfigError(`Server ${server.id}: workspace must not be the user home directory (${workspace})`);
  }
  const insideProject = !path.relative(projectRoot, workspace).startsWith('..');
  const insideTemp = !path.relative(path.resolve(process.env.TEMP || process.env.TMP || '.'), workspace).startsWith('..');
  if (!insideProject && !insideTemp) {
    throw new ConfigError(
      `Server ${server.id}: workspace must live inside the project root or the system temp directory (got ${workspace})`,
    );
  }
}

function buildChildEnv(server) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!server.sandbox.preserveProxy && PROXY_KEYS.has(key.toLowerCase())) continue;
    env[key] = value;
  }
  for (const [key, value] of Object.entries(server.env || {})) {
    env[key] = String(value);
  }
  env.MCP_PROBE = '1';
  env.MCP_PROBE_SERVER_ID = server.id;
  env.MCP_PROBE_WORKSPACE = server.workspace;
  env.MCP_PROBE_SANDBOX_ROOT = server.sandbox.root;
  return env;
}

export function resolveTemplate(value, vars) {
  if (typeof value === 'string') {
    return value.replace(/\$\{([^}]+)\}/g, (match, name) => {
      if (name.startsWith('env:')) {
        const envName = name.slice(4);
        return process.env[envName] ?? match;
      }
      if (Object.prototype.hasOwnProperty.call(vars, name)) {
        const value = vars[name];
        if (value === '') return match;
        return String(value);
      }
      return match;
    });
  }
  if (Array.isArray(value)) return value.map((item) => resolveTemplate(item, vars));
  if (value && typeof value === 'object') return mapValues(value, (item) => resolveTemplate(item, vars));
  return value;
}

function mapValues(object, mapper) {
  const out = {};
  for (const [key, value] of Object.entries(object || {})) out[key] = mapper(value);
  return out;
}

export function matchToolPattern(name, patterns) {
  if (!patterns || patterns.length === 0) return false;
  return patterns.some((pattern) => {
    if (pattern === name) return true;
    if (pattern.includes('*')) {
      const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
      return new RegExp(`^${escaped}$`).test(name);
    }
    return false;
  });
}
