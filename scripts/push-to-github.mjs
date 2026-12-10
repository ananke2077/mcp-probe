import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const repoUrl = process.argv[2];
if (!repoUrl || !/^https:\/\/github\.com\/[^/]+\/[^/]+(\.git)?$/.test(repoUrl)) {
  console.error('Usage: node scripts/push-to-github.mjs https://github.com/<user>/mcp-probe.git');
  process.exit(1);
}

const candidates = [
  process.env.MCP_PROBE_GIT,
  'D:\\dsh-workspace\\_tools\\MinGit\\cmd\\git.exe',
  'C:\\Program Files\\Git\\cmd\\git.exe',
  'git',
].filter(Boolean);
const git = candidates.find((candidate) => {
  if (candidate === 'git') {
    const probe = spawnSync('git', ['--version'], { stdio: 'ignore' });
    return probe.status === 0;
  }
  return fs.existsSync(candidate);
});
if (!git) {
  console.error('git not found. Set MCP_PROBE_GIT to git.exe or install Git.');
  process.exit(2);
}

const repo = process.cwd();
function run(args, { allowFail = false } = {}) {
  console.log(`> git ${args.join(' ')}`);
  const result = spawnSync(git, ['-C', repo, ...args], { stdio: 'inherit' });
  if (result.status !== 0 && !allowFail) process.exit(result.status || 1);
}
run(['remote', 'remove', 'origin'], { allowFail: true });
run(['remote', 'add', 'origin', repoUrl]);
run(['push', '-u', 'origin', 'main']);
run(['push', 'origin', 'v0.1.0']);
console.log(`\npushed main and v0.1.0 to ${repoUrl}`);
console.log('Open the Actions tab and wait for selftest + dogfood.');
