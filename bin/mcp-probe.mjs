#!/usr/bin/env node
import { parseArgs, HELP } from '../src/cli/args.mjs';
import { ConfigError } from '../src/config.mjs';
import { PROBES } from '../src/probe/catalog.mjs';
import { formatDuration } from '../src/util/time.mjs';

const { command, flags, positionals } = parseArgs(process.argv.slice(2));

if (flags.help) {
  console.log(HELP);
  process.exit(0);
}

try {
  switch (command) {
    case 'scan': {
      const { runScan } = await import('../src/cli/scan.mjs');
      const result = await runScan(flags);
      process.exitCode = result.exitCode;
      break;
    }
    case 'list-probes': {
      console.log('mcp-probe — 20 runtime probes\n');
      console.log(['ID', 'Category', 'Probe'].map((value, index) => value.padEnd(index === 2 ? 0 : 10)).join(' '));
      for (const probe of PROBES) {
        console.log(`${probe.id.padEnd(5)} ${probe.category.padEnd(10)} ${probe.title}`);
      }
      console.log('\nRun `mcp-probe scan --config <servers.json> --probes C1,C3,E2` to focus on specific probes.');
      break;
    }
    case 'diff': {
      const { runDiff } = await import('../src/cli/diff.mjs');
      const result = await runDiff(flags, positionals);
      process.exitCode = result.exitCode;
      break;
    }
    case 'bench': {
      const { runBench } = await import('../src/cli/bench.mjs');
      const result = await runBench(flags);
      process.exitCode = result.exitCode;
      break;
    }
    case 'init': {
      const { runInit } = await import('../src/cli/init.mjs');
      const result = await runInit(flags);
      process.exitCode = result.exitCode;
      break;
    }
    case 'doctor': {
      const { runDoctor } = await import('../src/cli/doctor.mjs');
      const result = await runDoctor(flags);
      process.exitCode = result.exitCode;
      break;
    }
    case 'help':
    case undefined:
      console.log(HELP);
      break;
    default:
      console.error(`Unknown command: ${command}\n`);
      console.log(HELP);
      process.exitCode = 3;
  }
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(`config error: ${error.message}`);
    if (error.details?.length) for (const detail of error.details) console.error(`  - ${detail}`);
    process.exitCode = 3;
  } else {
    console.error(`mcp-probe error: ${error?.stack || error?.message || error}`);
    process.exitCode = 2;
  }
}
