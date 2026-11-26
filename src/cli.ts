import { parseArgs } from 'node:util';

import { runInstallation, runStatus } from './cli-installation.js';
import { CLI_MESSAGES, defaultLanguage, type CliMessages, type Language } from './cli-messages.js';
import { runRoleModels, type RoleModelAction } from './cli-role-models.js';
import { runUpgrade } from './cli-upgrade.js';
import type { ClientId } from './contracts.js';

type Command = (
  | { readonly name: 'install'; readonly client: ClientId; readonly yes: boolean }
  | { readonly name: 'status'; readonly client: ClientId }
  | { readonly name: 'uninstall'; readonly client: ClientId; readonly yes: boolean }
  | { readonly name: 'upgrade'; readonly client: ClientId; readonly yes: boolean }
  | { readonly name: 'role-models'; readonly action: RoleModelAction; readonly client: ClientId }
) & { readonly lang?: Language };

class ClientInputError extends Error {
  constructor(
    message: string,
    readonly language: Language,
  ) {
    super(message);
  }
}

type ExecuteCommand = (command: Command) => Promise<void>;

export async function runCli(
  args: readonly string[],
  execute: ExecuteCommand = executeCommand,
): Promise<number> {
  try {
    const command = parseCommand(args);
    if (command.name === 'help') {
      printUsage(CLI_MESSAGES[command.lang]);
      return 0;
    }
    await execute(command);
    return 0;
  } catch (error) {
    if (error instanceof Error && error.name === 'ExitPromptError') {
      return 130;
    }
    if (error instanceof ClientInputError) printUsage(CLI_MESSAGES[error.language], console.error);
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

function printUsage(messages: CliMessages, write = console.log): void {
  write(
    [
      messages.help.usage,
      '',
      `${messages.help.commands}:`,
      '  install --client codex|claude-code [--yes] [--lang zh|ja|en]',
      '  status --client codex|claude-code [--lang zh|ja|en]',
      '  uninstall --client codex|claude-code [--yes] [--lang zh|ja|en]',
      '  upgrade --client codex|claude-code [--yes] [--lang zh|ja|en]',
      '  role-models <inspect|preview|apply> --client codex|claude-code [--lang zh|ja|en]',
      '',
      `  -h, --help  ${messages.help.showUsage}`,
      '',
      messages.input.installRequires,
      messages.input.uninstallRequires,
      messages.input.upgradeRequires,
    ].join('\n'),
  );
}

function parseCommand(args: readonly string[]): Command | { name: 'help'; lang: Language } {
  const { values, positionals, tokens } = parseArgs({
    args: [...args],
    allowPositionals: true,
    strict: false,
    tokens: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      client: { type: 'string' },
      yes: { type: 'boolean' },
      lang: { type: 'string' },
    },
  });
  const systemLanguage = defaultLanguage();
  const fallback = CLI_MESSAGES[systemLanguage].input;
  // Validate the language first so argument errors use the requested language when it is valid.
  let lang: Language | undefined;
  for (const token of tokens) {
    if (token.kind === 'option' && token.name === 'lang') {
      const value = readOptionValue(token, fallback);
      if (value !== 'zh' && value !== 'ja' && value !== 'en') {
        throw new Error(fallback.unsupportedLanguage(value));
      }
      lang = value;
    }
  }

  const input = CLI_MESSAGES[lang ?? systemLanguage].input;
  let client: ClientId | undefined;
  for (const token of tokens) {
    if (token.kind !== 'option') {
      continue;
    }
    switch (token.name) {
      case 'lang':
        break;
      case 'client': {
        let value: string;
        try {
          value = readOptionValue(token, input);
        } catch (error) {
          throw new ClientInputError(
            error instanceof Error ? error.message : String(error),
            lang ?? systemLanguage,
          );
        }
        if (value !== 'codex' && value !== 'claude-code') {
          throw new ClientInputError(input.unsupportedClient(value), lang ?? systemLanguage);
        }
        client = value;
        break;
      }
      case 'help':
      case 'yes':
        if (token.value !== undefined) {
          throw new Error(input.extraValue(token.rawName));
        }
        break;
      default:
        throw new Error(input.unknownOption(token.rawName));
    }
  }
  const [name, extra, trailing] = positionals;
  if (name === 'role-models') {
    if (trailing !== undefined) throw new Error(input.unexpectedArgument(trailing));
    if (values.yes) throw new Error(input.commandOption('--yes', name));
    if (values.help) return { name: 'help', lang: lang ?? systemLanguage };
    if (extra !== 'inspect' && extra !== 'preview' && extra !== 'apply') {
      throw new Error(input.roleModelAction);
    }
    if (!client) throw new ClientInputError(input.clientRequired, lang ?? systemLanguage);
    return { name, action: extra, client, lang };
  }
  if (extra !== undefined) {
    throw new Error(input.unexpectedArgument(extra));
  }
  if (
    name === undefined &&
    client === undefined &&
    !values.yes &&
    (values.help || args.length === 0)
  ) {
    return { name: 'help', lang: lang ?? systemLanguage };
  }
  if (name !== 'install' && name !== 'status' && name !== 'uninstall' && name !== 'upgrade') {
    throw new Error(name === undefined ? input.missingCommand : input.unknownCommand(name));
  }
  const yes = values.yes === true;
  if (yes && name === 'status') {
    throw new Error(input.commandOption('--yes', name));
  }
  if (values.help) {
    return { name: 'help', lang: lang ?? systemLanguage };
  }
  if (!client) throw new ClientInputError(input.clientRequired, lang ?? systemLanguage);
  switch (name) {
    case 'install':
      return { name, client, yes, lang };
    case 'status':
      return { name, client, lang };
    case 'uninstall':
    case 'upgrade':
      return { name, client, yes, lang };
  }
}

function readOptionValue(
  token: { readonly rawName: string; readonly value?: string; readonly inlineValue?: boolean },
  input: CliMessages['input'],
): string {
  if (token.value === undefined || (!token.inlineValue && token.value.startsWith('-'))) {
    throw new Error(input.missingValue(token.rawName));
  }
  return token.value;
}

async function executeCommand(command: Command): Promise<void> {
  const language = command.lang ?? defaultLanguage();
  const { input } = CLI_MESSAGES[language];
  if (command.name === 'role-models') {
    await runRoleModels(command.action, command.client);
    return;
  }
  if (command.name === 'status') {
    await runStatus(language, command.client);
    return;
  }
  const prompted = !command.yes && process.stdin.isTTY && process.stdout.isTTY;
  if (command.name === 'upgrade') {
    if (!command.yes && !prompted) {
      throw new Error(input.upgradeRequires);
    }
    await runUpgrade(prompted === true, language, command.client);
    return;
  }
  if (prompted) {
    await runInstallation({ ...command, confirmation: 'prompt' }, language);
    return;
  }
  if (command.name === 'install') {
    if (!command.yes) {
      throw new Error(input.installRequires);
    }
    await runInstallation(
      { name: 'install', client: command.client, confirmation: 'confirmed' },
      language,
    );
    return;
  }
  if (!command.yes) {
    throw new Error(input.uninstallRequires);
  }
  await runInstallation(
    { name: 'uninstall', client: command.client, confirmation: 'confirmed' },
    language,
  );
}
