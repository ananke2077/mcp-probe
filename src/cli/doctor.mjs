import path from 'node:path';
import { loadConfig, ConfigError } from '../config.mjs';
import { exists } from '../util/fs.mjs';

export async function runDoctor(flags) {
  console.log('mcp-probe doctor');
  console.log(`  node: ${process.version} (${process.execPath})`);
  console.log(`  platform: ${process.platform}-${process.arch}`);
  console.log(`  cwd: ${process.cwd()}`);
  console.log('');

  if (!flags.config) {
    console.log('  no --config given; skipping server checks');
    console.log('  create one with: mcp-probe init');
    return { exitCode: 0 };
  }

  let config;
  try {
    config = await loadConfig(flags.config);
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`  config error: ${error.message}`);
      return { exitCode: 3 };
    }
    throw error;
  }

  console.log(`  config: ${config.path}`);
  console.log(`  project root: ${config.projectRoot}`);
  console.log(`  servers: ${config.servers.length}`);
  console.log('');

  let failures = 0;
  for (const server of config.servers) {
    const checks = [];
    if (server.transport === 'http') {
      checks.push(`url ${server.url}`);
    } else {
      const commandExists = path.isAbsolute(server.command) ? await exists(server.command) : true;
      if (!commandExists) failures += 1;
      checks.push(`command ${commandExists ? 'ok' : 'MISSING'}: ${server.command}`);
      checks.push(`workspace: ${server.workspace}`);
      checks.push(`cwd: ${server.cwd}`);
    }
    if (server.env && Object.keys(server.env).length > 0) {
      const sensitive = Object.keys(server.env).filter((key) => /token|secret|key|password/i.test(key));
      if (sensitive.length > 0) checks.push(`env secrets: ${sensitive.map((key) => `${key}=***`).join(', ')}`);
    }
    console.log(`  [${server.transport}] ${server.id}`);
    for (const check of checks) console.log(`      ${check}`);
  }

  if (failures > 0) {
    console.error(`\n${failures} server command(s) are missing.`);
    return { exitCode: 1 };
  }
  console.log('\nall commands resolve.');
  return { exitCode: 0 };
}
