import path from 'node:path';
import { readJson } from '../util/fs.mjs';
import { diffPayloads, renderDiffText, renderDiffMarkdown } from '../report/diff.mjs';
import { ConfigError } from '../config.mjs';

const RANK = { high: 3, medium: 2, low: 1, info: 0 };

export async function runDiff(flags, positionals) {
  if (positionals.length < 2) throw new ConfigError('diff requires <old-report.json> <new-report.json>');
  const [oldPath, newPath] = positionals.map((item) => path.resolve(process.cwd(), item));
  let previous;
  let current;
  try {
    previous = await readJson(oldPath);
    current = await readJson(newPath);
  } catch (error) {
    throw new ConfigError(error.message);
  }
  const diff = diffPayloads(previous, current);
  if (flags.json) {
    console.log(JSON.stringify(diff, null, 2));
  } else if (flags.markdown) {
    console.log(renderDiffMarkdown(diff));
  } else {
    console.log(renderDiffText(diff));
  }

  const failOn = String(flags['fail-on'] || 'high').toLowerCase();
  const threshold = RANK[failOn];
  if (failOn === 'none' || threshold === undefined) return { exitCode: 0, diff };
  const failing = diff.new.filter((finding) => RANK[finding.severity] >= threshold);
  if (failing.length > 0) {
    console.error(`${failing.length} new finding(s) at or above ${failOn}`);
    return { exitCode: 1, diff };
  }
  return { exitCode: 0, diff };
}
