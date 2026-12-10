import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Usage: node scripts/run-tests.mjs tests/unit tests/integration
// Runs the built-in test runner over explicit files so it works in restricted
// environments where shell glob expansion is unavailable.
const roots = process.argv.slice(2).filter(Boolean);
if (roots.length === 0) roots.push('tests/unit', 'tests/integration');

function collect(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collect(full));
    else if (entry.isFile() && entry.name.endsWith('.test.mjs')) out.push(full);
  }
  return out;
}

const files = [];
for (const root of roots) {
  let stat;
  try {
    stat = statSync(root);
  } catch {
    console.error(`test path not found: ${root}`);
    process.exit(1);
  }
  if (stat.isDirectory()) files.push(...collect(root).sort());
  else files.push(root);
}

if (files.length === 0) {
  console.error('no test files found');
  process.exit(1);
}

console.log(`running ${files.length} test file(s)`);
const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exit(result.status === null ? 1 : result.status);
