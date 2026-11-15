import { parseArgs } from 'node:util';

import type { Language } from './cli-messages.js';
import type { ClientId } from './contracts.js';
import { runInteractive } from './interactive.js';

const USAGE = [
  'Usage: praxis <command> [options]',
  '',
  'Commands:',
  '  install [--client codex] [--yes] [--lang zh|ja|en]',
  '  status [--lang zh|ja|en]',
  '  uninstall [--yes] [--lang zh|ja|en]',
  '',
  '  -h, --help  Show command usage',
].join('\n');

type Command = (
  | { readonly name: 'install'; readonly client?: ClientId; readonly yes: boolean }
  | { readonly name: 'status' }
  | { readonly name: 'uninstall'; readonly yes: boolean }
) & { readonly lang?: Language };

type ExecuteCommand = (command: Command) => Promise<void>;

export async function runCli(
  args: readonly string[],
  execute: ExecuteCommand = executeCommand,
): Promise<number> {
  try {
    const command = parseCommand(args);
    if (!command) {
      console.log(USAGE);
      return 0;
    }
    await execute(command);
    return 0;
  } catch (error) {
    if (error instanceof Error && error.name === 'ExitPromptError') {
      return 130;
    }
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

function parseCommand(args: readonly string[]): Command | undefined {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      client: { type: 'string' },
      yes: { type: 'boolean' },
      lang: { type: 'string' },
    },
  });
  const [name, extra] = positionals;
  if (extra !== undefined) {
    throw new Error(`Unexpected argument: ${extra}`);
  }
  const { client, lang } = values;
  if (lang !== undefined && lang !== 'zh' && lang !== 'ja' && lang !== 'en') {
    throw new Error(`Unsupported language: ${lang}`);
  }
  if (name === undefined && (values.help || args.length === 0)) {
    return undefined;
  }
  if (name !== 'install' && name !== 'status' && name !== 'uninstall') {
    throw new Error(name === undefined ? 'Missing command.' : `Unknown command: ${name}`);
  }
  if (values.yes !== undefined && name === 'status') {
    throw new Error('Option --yes is not allowed for status.');
  }
  if (client !== undefined && name !== 'install') {
    throw new Error(`Option --client is not allowed for ${name}.`);
  }
  if (client !== undefined && client !== 'codex') {
    throw new Error(`Unsupported client: ${client}`);
  }
  if (values.help) {
    return undefined;
  }
  const yes = values.yes ?? false;
  switch (name) {
    case 'install':
      return { name, client, yes, lang };
    case 'status':
      return { name, lang };
    case 'uninstall':
      return { name, yes, lang };
  }
}

async function executeCommand(command: Command): Promise<void> {
  if (command.name !== 'status' && !command.yes && process.stdin.isTTY && process.stdout.isTTY) {
    await runInteractive(command);
    return;
  }
  throw new Error(`The ${command.name} command is not available yet.`);
}
