#!/usr/bin/env node

import { runCli } from './cli.js';
import { continueUpgrade, UPGRADE_CONTINUATION } from './cli-upgrade.js';

const args = process.argv.slice(2);
process.exitCode =
  args[0] === UPGRADE_CONTINUATION ? await continueUpgrade(args.slice(1)) : await runCli(args);
