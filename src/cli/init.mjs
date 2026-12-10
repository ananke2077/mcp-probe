import path from 'node:path';
import { exists, writeJson } from '../util/fs.mjs';

const TEMPLATE = {
  version: 1,
  projectRoot: '.',
  defaults: {
    timeoutMs: 10000,
    budgetMs: 180000,
    maxTools: 8,
    maxOutputBytes: 65536,
    discoveryBytes: 32768,
  },
  servers: [
    {
      id: 'filesystem',
      title: 'Example filesystem server',
      transport: 'stdio',
      command: '${node}',
      args: ['${projectRoot}/servers/node_modules/@modelcontextprotocol/server-filesystem/dist/index.js', '${root}'],
      sandbox: {
        workspace: '.work/filesystem',
        root: 'root',
      },
      notes: 'Replace args with the command that starts your own server.',
    },
  ],
};

export async function runInit(flags) {
  const target = path.resolve(process.cwd(), flags.path || 'mcp-probe.config.json');
  if (await exists(target) && !flags.force) {
    console.error(`refusing to overwrite ${target} (use --force)`);
    return { exitCode: 1 };
  }
  await writeJson(target, TEMPLATE);
  console.log(`example config written: ${target}`);
  console.log('Edit the server command, then run: mcp-probe scan --config ' + path.basename(target));
  return { exitCode: 0 };
}
