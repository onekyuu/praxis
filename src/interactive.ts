import { findPackageJSON } from 'node:module';
import { homedir } from 'node:os';
import { dirname } from 'node:path';

import { confirm, select } from '@inquirer/prompts';

import { CLI_MESSAGES, defaultLanguage, type CliMessages, type Language } from './cli-messages.js';
import type { ClientId } from './contracts.js';
import {
  applyInstall,
  applyUninstall,
  getInstallStatus,
  InstallationFailure,
  type InstallPreview,
  previewLocalInstall,
  previewUninstall,
} from './installation.js';

type InteractiveCommand = (
  { readonly name: 'install'; readonly client?: ClientId } | { readonly name: 'uninstall' }
) & { readonly lang?: Language };

export async function runInteractive(command: InteractiveCommand): Promise<void> {
  const initialLanguage = command.lang ?? defaultLanguage();
  const language = await select<Language | 'cancel'>({
    message: '语言 / 言語 / Language',
    choices: [
      { name: '中文', value: 'zh' },
      { name: '日本語', value: 'ja' },
      { name: 'English', value: 'en' },
      { name: '取消 / キャンセル / Cancel', value: 'cancel' },
    ],
    default: initialLanguage,
  });
  if (language === 'cancel') {
    const messages = CLI_MESSAGES[initialLanguage];
    console.log(
      command.name === 'install' ? messages.installCancelled : messages.uninstallCancelled,
    );
    return;
  }
  const messages = CLI_MESSAGES[language];
  try {
    await applyInteractiveCommand(command, messages);
  } catch (error) {
    if (error instanceof Error && error.name === 'ExitPromptError') {
      throw error;
    }
    const details = formatFailure(error, messages);
    const heading = command.name === 'install' ? messages.installFailed : messages.uninstallFailed;
    throw new Error([heading, ...details].join('\n'), { cause: error });
  }
}

async function applyInteractiveCommand(
  command: InteractiveCommand,
  messages: CliMessages,
): Promise<void> {
  const options = { homeDirectory: homedir() };
  const installing = command.name === 'install';
  const preview = installing
    ? await previewInteractiveInstall(command.client, messages, options)
    : await previewUninstall(options);
  if (!preview.ok) {
    throw new Error(preview.error.message);
  }
  printPreview(preview.value, messages, installing);
  if (preview.value.conflicts.length || preview.value.limitations.length) {
    throw new Error(installing ? messages.installFailed : messages.uninstallFailed);
  }
  const apply = await confirm({
    message: installing ? messages.installConfirm : messages.uninstallConfirm,
    default: false,
    theme: {
      keywords: { yes: messages.yes, no: messages.no, error: () => messages.confirmAnswer },
    },
  });
  if (!apply) {
    console.log(installing ? messages.installCancelled : messages.uninstallCancelled);
    return;
  }
  if (installing) {
    const packageManifest = findPackageJSON(import.meta.url);
    if (!packageManifest) {
      throw new Error(messages.installFailed);
    }
    await applyInstall(preview.value, { ...options, packageDirectory: dirname(packageManifest) });
    console.log(messages.installComplete);
    return;
  }
  await applyUninstall(preview.value, options);
  console.log(
    preview.value.deployment === 'none' ? messages.alreadyRemoved : messages.uninstallComplete,
  );
}

async function previewInteractiveInstall(
  client: ClientId | undefined,
  messages: CliMessages,
  options: { readonly homeDirectory: string },
) {
  const status = await getInstallStatus(options);
  console.log(
    `${messages.current}: ${messages.resources[status.resources]}. ${messages.hostStates[status.host.state]}`,
  );
  const selectedClient =
    client ??
    (await select<ClientId>({
      message: messages.selectClient,
      choices: [{ name: 'Codex', value: 'codex' }],
      theme: { style: { keysHelpTip: () => undefined } },
    }));
  return previewLocalInstall({ client: selectedClient }, options);
}

function printPreview(preview: InstallPreview, messages: CliMessages, installing: boolean): void {
  const guidance = preview.resources.flatMap((resource) =>
    resource.kind === 'guidance' ? [resource.guidance] : [],
  );
  const hostActions = preview.hostActions.map((action) => messages.hostActions[action]);
  const limitations = preview.limitations.map((code) => formatIssue(code, messages));
  const conflicts = preview.conflicts.map((code) => formatIssue(code, messages));
  const lines = [
    installing ? messages.installPreview : messages.uninstallPreview,
    `${messages.client}: Codex`,
    `${messages.skills}: ${preview.entries.join(', ')}`,
    `${messages.guidance}: ${[...guidance, 'README.md'].join(', ')}`,
    `${messages.target}: ${preview.targetDirectory}`,
    `${messages.deploymentLabel}: ${messages.deployment[preview.deployment]}`,
    `${messages.hostLabel}: ${hostActions.join(', ') || messages.none}`,
    `${messages.limitations}: ${limitations.join(', ') || messages.none}`,
    `${messages.conflicts}: ${conflicts.join(', ') || messages.none}`,
  ];
  if (preview.removesMarketplace) {
    lines.push(messages.removeMarketplace);
  }
  if (preview.clearsLocalFiles) {
    lines.push(messages.clearsLocalFiles);
  }
  console.log(lines.join('\n'));
}

function formatIssue(code: string, messages: CliMessages): string {
  const issues: Readonly<Record<string, string | undefined>> = messages.issues;
  return Object.hasOwn(issues, code) ? `${issues[code]} (${code})` : code;
}

function formatFailure(error: unknown, messages: CliMessages): string[] {
  if (error instanceof InstallationFailure) {
    const { deployment, targetDirectory, backupDirectory } = error.remaining;
    return [
      formatIssue(error.code, messages),
      `${messages.failureStep}: ${error.action ?? error.step}`,
      `${messages.remainingFiles}: ${messages.remaining[deployment]} (${backupDirectory ?? targetDirectory})`,
      messages.recovery[error.nextAction],
    ];
  }
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return [formatIssue(error.code, messages)];
  }
  return [];
}
