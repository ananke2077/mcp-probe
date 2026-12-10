const VALUE_FLAGS = new Set([
  'config', 'out', 'format', 'baseline', 'fail-on', 'timeout', 'budget', 'max-tools',
  'parallel', 'probes', 'server', 'corpus', 'path', 'min-recall', 'max-fp', 'json-out',
]);

const BOOLEAN_FLAGS = new Set([
  'update-baseline', 'allow-mutating', 'allow-write', 'verbose', 'quiet', 'json',
  'markdown', 'real', 'force', 'help', 'list', 'strict', 'strict-init',
]);

export function parseArgs(argv) {
  const flags = {};
  const positionals = [];
  let command = null;

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '-h') {
      setFlag(flags, 'help', true);
      continue;
    }
    if (token === '--') {
      positionals.push(...argv.slice(index + 1));
      break;
    }
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      const name = (eq === -1 ? token.slice(2) : token.slice(2, eq)).toLowerCase();
      if (eq !== -1) {
        setFlag(flags, name, token.slice(eq + 1));
        continue;
      }
      if (BOOLEAN_FLAGS.has(name)) {
        setFlag(flags, name, true);
        continue;
      }
      if (!VALUE_FLAGS.has(name)) throw new Error(`Unknown option --${name}`);
      const next = argv[index + 1];
      if (next === undefined || next.startsWith('--')) throw new Error(`Option --${name} needs a value`);
      setFlag(flags, name, next);
      index += 1;
      continue;
    }
    if (token.startsWith('-') && token.length > 1) {
      throw new Error(`Unknown option ${token}`);
    }
    if (!command) {
      command = token;
    } else {
      positionals.push(token);
    }
  }

  return { command, flags, positionals };
}

function setFlag(flags, name, value) {
  if (flags[name] === undefined) {
    flags[name] = value;
    return;
  }
  if (Array.isArray(flags[name])) {
    flags[name].push(value);
    return;
  }
  flags[name] = [flags[name], value];
}

export function flagList(flags, name) {
  const value = flags[name];
  if (value === undefined) return null;
  const items = Array.isArray(value) ? value : [value];
  return items.flatMap((item) => String(item).split(',')).map((item) => item.trim()).filter(Boolean);
}

export function flagNumber(flags, name) {
  const value = flags[name];
  if (value === undefined) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`--${name} must be a number`);
  return parsed;
}

export const HELP = `mcp-probe — behavior-level contract testing for MCP servers

Usage:
  mcp-probe scan --config <servers.json> [options]
  mcp-probe diff <old-report.json> <new-report.json> [--json|--markdown]
  mcp-probe bench [--corpus fixtures/corpus.json] [--out bench/results]
  mcp-probe list-probes
  mcp-probe init [--path mcp-probe.config.json] [--force]
  mcp-probe doctor [--config <servers.json>]

Scan options:
  --config <path>        Server configuration (required)
  --server <ids>         Comma-separated server ids (default: all)
  --probes <ids>         Comma-separated probe ids, e.g. C1,C3,E2
  --out <dir>            Output directory (default: ./mcp-probe-report)
  --format <list>        json,html,sarif (default: json,html)
  --baseline <path>      Compare against a previous report or baseline
  --update-baseline      Write the current findings as the new baseline
  --fail-on <level>      high|medium|low|none (default: high)
  --timeout <ms>         Per-call timeout (default: 10000)
  --budget <ms>          Per-server wall-clock budget (default: 180000)
  --max-tools <n>        Tools sampled per server (default: 8)
  --parallel <n>         Servers scanned concurrently (default: 1)
  --allow-mutating       Permit calls to mutating tools inside the sandbox
  --allow-write          Permit the path-confinement write probe
  --strict-init          Exit 2 when a server cannot be started (default: report it, exit 0)
  --verbose              More logging
  --quiet                Only warnings and errors

Exit codes: 0 pass, 1 gate failure, 2 harness/init error (with --strict-init), 3 configuration error.
`;
