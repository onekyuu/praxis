import { findPackageJSON } from 'node:module';
import { homedir } from 'node:os';
import { basename, dirname } from 'node:path';

import { confirm, select } from '@inquirer/prompts';

import { CLI_MESSAGES, type CliMessages, type Language } from './cli-messages.js';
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

type InstallCommand =
  | { readonly name: 'install'; readonly confirmation: 'prompt'; readonly client?: ClientId }
  | { readonly name: 'install'; readonly confirmation: 'confirmed'; readonly client: ClientId };

type InstallationCommand =
  InstallCommand | { readonly name: 'uninstall'; readonly confirmation: 'prompt' | 'confirmed' };

export async function runInstallation(
  command: InstallationCommand,
  initialLanguage: Language,
): Promise<void> {
  const language =
    command.confirmation === 'prompt'
      ? await select<Language | 'cancel'>({
          message: '语言 / 言語 / Language',
          choices: [
            { name: '中文', value: 'zh' },
            { name: '日本語', value: 'ja' },
            { name: 'English', value: 'en' },
            { name: '取消 / キャンセル / Cancel', value: 'cancel' },
          ],
          default: initialLanguage,
        })
      : initialLanguage;
  if (language === 'cancel') {
    const messages = CLI_MESSAGES[initialLanguage];
    console.log(
      command.name === 'install' ? messages.installCancelled : messages.uninstallCancelled,
    );
    return;
  }
  const messages = CLI_MESSAGES[language];
  try {
    await applyCommand(command, messages);
  } catch (error) {
    if (error instanceof Error && error.name === 'ExitPromptError') {
      throw error;
    }
    const details = formatFailure(error, messages);
    if (
      command.name === 'install' &&
      error instanceof Error &&
      'code' in error &&
      (error.code === 'TARGET_UNOWNED' ||
        error.code === 'INVALID_TARGET' ||
        error.code === 'SOURCE_CONFLICT')
    ) {
      details.push(messages.issues.INSTALL_PREVIEW_CHANGED);
    }
    const heading = command.name === 'install' ? messages.installFailed : messages.uninstallFailed;
    throw new Error([heading, ...details].join('\n'), { cause: error });
  }
}

export async function runStatus(language: Language): Promise<void> {
  const messages = CLI_MESSAGES[language];
  const labels = messages.status;
  const status = await getInstallStatus({ homeDirectory: homedir() }).catch((error: unknown) => {
    throw new Error([labels.failed, ...formatFailure(error, messages)].join('\n'), {
      cause: error,
    });
  });
  const { host } = status;
  const lines = [
    labels.heading,
    `${messages.client}: Codex`,
    `${messages.target}: ${status.targetDirectory}`,
    `${messages.preflight.candidateVersion}: ${status.candidateVersion ?? messages.hostStates['not-checked']}`,
    `${labels.version}: ${status.version ?? messages.none}`,
    `${labels.files}: ${messages.resources[status.resources]}`,
    `${labels.publication}: ${messages.remaining[status.publication]}`,
    `${labels.host}: ${messages.hostStates[host.state]}`,
  ];
  if ('version' in host) {
    lines.push(`${labels.hostVersion}: ${host.version}`);
  }
  if (host.state === 'unconfirmed') {
    lines.push(`${messages.limitations}: ${formatIssue(host.code, messages)}`);
  }
  lines.push(
    `${messages.conflicts}: ${status.conflict ? formatIssue(status.conflict, messages) : messages.none}`,
    `${labels.next}: ${labels.nextActions[status.nextAction]}`,
    `${labels.tasks}: ${labels.taskVerification[status.taskVerification]}`,
  );
  console.log(lines.join('\n'));
}

async function applyCommand(command: InstallationCommand, messages: CliMessages): Promise<void> {
  const options = { homeDirectory: homedir() };
  const installing = command.name === 'install';
  const packageManifest = installing && findPackageJSON(import.meta.url);
  if (installing && !packageManifest) {
    throw new Error(messages.installFailed);
  }
  const installOptions = packageManifest
    ? { ...options, packageDirectory: dirname(packageManifest) }
    : undefined;
  const preview =
    installing && installOptions
      ? await previewForInstall(command, messages, installOptions)
      : await previewUninstall(options);
  if (!preview.ok) {
    throw new Error(preview.error.message);
  }
  printPreview(preview.value, messages, installing);
  if (preview.value.conflicts.length || preview.value.limitations.length) {
    throw new Error(installing ? messages.installFailed : messages.uninstallFailed);
  }
  if (
    command.confirmation === 'prompt' &&
    !(await confirm({
      message: installing ? messages.installConfirm : messages.uninstallConfirm,
      default: false,
      theme: {
        keywords: { yes: messages.yes, no: messages.no, error: () => messages.confirmAnswer },
      },
    }))
  ) {
    console.log(installing ? messages.installCancelled : messages.uninstallCancelled);
    return;
  }
  if (installOptions) {
    await applyInstall(preview.value, installOptions);
    console.log(
      preview.value.maintenance === 'unchanged'
        ? messages.preflight.alreadyCurrent
        : messages.installComplete,
    );
    return;
  }
  await applyUninstall(preview.value, options);
  console.log(
    preview.value.deployment === 'none' ? messages.alreadyRemoved : messages.uninstallComplete,
  );
}

async function previewForInstall(
  command: InstallCommand,
  messages: CliMessages,
  options: { readonly homeDirectory: string; readonly packageDirectory: string },
) {
  if (command.confirmation === 'confirmed') {
    return previewLocalInstall({ client: command.client }, options);
  }
  const status = await getInstallStatus(options);
  console.log(
    `${messages.current}: ${messages.resources[status.resources]}. ${messages.hostStates[status.host.state]}`,
  );
  const selectedClient =
    command.client ??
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
  if (preview.dependencyDetail) {
    limitations.push(preview.dependencyDetail);
  }
  const conflicts = preview.conflicts.map((code) => formatIssue(code, messages));
  const lines = [
    installing ? messages.installPreview : messages.uninstallPreview,
    `${messages.client}: Codex`,
    `${messages.skills}: ${preview.entries.join(', ')}`,
    `${messages.guidance}: ${[...guidance, 'README.md'].join(', ')}`,
  ];
  if (installing) {
    const preflight = messages.preflight;
    const workflows = preview.resources.flatMap((resource) =>
      resource.kind === 'workflow' ? [basename(resource.source)] : [],
    );
    const notChecked = messages.hostStates['not-checked'];
    const installed =
      preview.installedVersion ??
      (preview.maintenance === 'initial-install' ? messages.none : notChecked);
    lines.push(
      `${preflight.workflows}: ${workflows.join(', ')}`,
      `${messages.status.version}: ${installed}`,
      `${preflight.candidateVersion}: ${preview.candidateVersion ?? notChecked}`,
      `${preflight.operation}: ${preflight.maintenance[preview.maintenance ?? 'blocked']}`,
      `${preflight.dependencies}: ${preflight.requiredDependencies}`,
    );
  }
  lines.push(
    `${messages.target}: ${preview.targetDirectory}`,
    `${messages.deploymentLabel}: ${messages.deployment[preview.deployment]}`,
    `${messages.hostLabel}: ${hostActions.join(', ') || messages.none}`,
    `${messages.limitations}: ${limitations.join(', ') || messages.none}`,
    `${messages.conflicts}: ${conflicts.join(', ') || messages.none}`,
  );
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
    const lines = [
      formatIssue(error.code, messages),
      `${messages.failureStep}: ${error.action ?? error.step}`,
      `${messages.remainingFiles}: ${messages.remaining[deployment]} (${backupDirectory ?? targetDirectory})`,
    ];
    if (error.host) {
      lines.push(`${messages.status.host}: ${messages.hostStates[error.host.state]}`);
      if ('version' in error.host) {
        lines.push(`${messages.status.hostVersion}: ${error.host.version}`);
      }
    }
    lines.push(messages.recovery[error.nextAction]);
    return lines;
  }
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return [formatIssue(error.code, messages)];
  }
  return [];
}
