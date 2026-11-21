import { execFile } from 'node:child_process';
import { findPackageJSON } from 'node:module';
import { dirname } from 'node:path';
import { promisify } from 'node:util';

import { formatFailure, printPreview } from './cli-installation.js';
import { CLI_MESSAGES, type CliMessages, type Language } from './cli-messages.js';
import { confirmOperation, selectLanguage } from './cli-prompts.js';
import { readCodexPackageVersion } from './hosts/codex.js';
import type { InstallStatus } from './installation.js';
import {
  compareVersions,
  type GlobalPraxis,
  installGlobalPraxis,
  isStableVersion,
  latestPraxisVersion,
  NpmUpgradeError,
  readGlobalPraxis,
  recheckGlobalPraxis,
  verifyGlobalPraxis,
} from './npm-upgrade.js';
import {
  applyUpgradePlugin,
  planUpgradePlugin,
  readUpgradePlugin,
  type UpgradePluginPlan,
  UpgradePluginError,
} from './upgrade-plugin.js';

export const UPGRADE_CONTINUATION = '--continue-upgrade';
const execFileAsync = promisify(execFile);

class ReportedUpgradeFailure extends Error {}

export async function runUpgrade(prompted: boolean, initialLanguage: Language): Promise<void> {
  const language = prompted ? await selectLanguage(initialLanguage) : initialLanguage;
  if (language === 'cancel') {
    console.log(CLI_MESSAGES[initialLanguage].upgrade.cancelled);
    return;
  }
  const messages = CLI_MESSAGES[language];
  const labels = messages.upgrade;
  let current: GlobalPraxis | undefined;
  let target: string | undefined;
  try {
    current = await verifyGlobalPraxis(runningPackageDirectory());
    target = await latestPraxisVersion(current.prefix);
    const comparison = compareVersions(current.version, target);
    const plan = await planUpgradePlugin(current.packageDirectory, target, comparison !== 0);
    console.log(
      [
        labels.preview,
        ...statusLines(messages, current.version, plan.status),
        `${labels.latest}: ${target}`,
        `${labels.prefix}: ${current.prefix}`,
      ].join('\n'),
    );
    if (comparison > 0 || plan.downgrade) {
      console.log(labels.downgrade);
      return;
    }
    if (comparison < 0) console.log(labels.install);
    if (plan.preview) printPreview(plan.preview, messages, true);
    else console.log(labels.noPlugin);
    if (comparison === 0 && (!plan.preview || plan.preview.maintenance === 'unchanged')) {
      console.log(messages.preflight.alreadyCurrent);
      return;
    }
    if (prompted && !(await confirmOperation(labels.confirm, messages))) {
      console.log(labels.cancelled);
      return;
    }
    await recheckGlobalPraxis(current);
    const confirmed = await planUpgradePlugin(current.packageDirectory, target, comparison < 0);
    if (confirmed.confirmation !== plan.confirmation) {
      throw new UpgradePluginError('INSTALL_PREVIEW_CHANGED');
    }
    if (comparison === 0) {
      await syncPlugin(confirmed, plan.confirmation, current.packageDirectory, target, messages);
      return;
    }
    const installed = await installGlobalPraxis(current, target);
    if (confirmed.preview) {
      await runNewEntry(installed.entry, language, target, plan.confirmation);
    } else {
      const actual = await planUpgradePlugin(installed.packageDirectory, target, false);
      await syncPlugin(actual, plan.confirmation, installed.packageDirectory, target, messages);
    }
  } catch (error) {
    if (
      error instanceof ReportedUpgradeFailure ||
      (error instanceof Error && error.name === 'ExitPromptError')
    )
      throw error;
    const actual = current && (await readGlobalPraxis(current.prefix).catch(() => undefined));
    const status =
      current && (await readUpgradePlugin(current.packageDirectory).catch(() => undefined));
    throw new Error(failureMessage(error, messages, actual?.version, status, target), {
      cause: error,
    });
  }
}

export async function continueUpgrade(args: readonly string[]): Promise<number> {
  const [language, target, approval] = args;
  if (
    (language !== 'zh' && language !== 'ja' && language !== 'en') ||
    !isStableVersion(target) ||
    !approval ||
    args.length !== 3
  )
    return 1;
  const messages = CLI_MESSAGES[language];
  let packageDirectory: string | undefined;
  let version: string | undefined;
  try {
    packageDirectory = runningPackageDirectory();
    version = await readCodexPackageVersion(packageDirectory);
    if (version !== target) throw new NpmUpgradeError('verify');
    const plan = await planUpgradePlugin(packageDirectory, target, false);
    await syncPlugin(plan, approval, packageDirectory, target, messages);
    return 0;
  } catch (error) {
    const status =
      packageDirectory && (await readUpgradePlugin(packageDirectory).catch(() => undefined));
    console.error(failureMessage(error, messages, version, status || undefined, target));
    return 1;
  }
}

function runningPackageDirectory(): string {
  const manifest = findPackageJSON(import.meta.url);
  if (!manifest) throw new NpmUpgradeError('ownership');
  return dirname(manifest);
}

async function runNewEntry(entry: string, language: Language, target: string, approval: string) {
  try {
    const { stdout } = await execFileAsync(process.execPath, [
      entry,
      UPGRADE_CONTINUATION,
      language,
      target,
      approval,
    ]);
    process.stdout.write(stdout);
  } catch (error) {
    if (
      error instanceof Error &&
      'stderr' in error &&
      typeof error.stderr === 'string' &&
      error.stderr.startsWith(CLI_MESSAGES[language].upgrade.failed)
    ) {
      throw new ReportedUpgradeFailure(error.stderr.trimEnd(), { cause: error });
    }
    throw new UpgradePluginError('INSTALL_PREVIEW_CHANGED');
  }
}

async function syncPlugin(
  plan: UpgradePluginPlan,
  approval: string,
  packageDirectory: string,
  version: string,
  messages: CliMessages,
) {
  const status = await applyUpgradePlugin(plan, approval, packageDirectory, version);
  const lines = statusLines(messages, version, status);
  if (!plan.preview) lines.push(messages.upgrade.noPlugin);
  else if (plan.preview.maintenance !== 'unchanged') lines.push(messages.installComplete);
  console.log(lines.join('\n'));
}

function statusLines(messages: CliMessages, cliVersion?: string, plugin?: InstallStatus): string[] {
  const unchecked = messages.hostStates['not-checked'];
  const lines = [`${messages.upgrade.cli}: ${cliVersion ?? unchecked}`];
  if (plugin) {
    const { host, version, publication } = plugin;
    lines.push(
      `${messages.status.version}: ${version ?? (plugin.resources === 'absent' ? messages.none : unchecked)}`,
      `${messages.status.publication}: ${messages.remaining[publication]}`,
      `${messages.status.host}: ${messages.hostStates[host.state]}`,
      `${messages.status.hostVersion}: ${'version' in host ? host.version : unchecked}`,
    );
  }
  return lines;
}

function failureMessage(
  error: unknown,
  messages: CliMessages,
  cliVersion?: string,
  plugin?: InstallStatus,
  target?: string,
): string {
  const labels = messages.upgrade;
  const stage = labels.stages[error instanceof NpmUpgradeError ? error.phase : 'plugin'];
  return [
    labels.failed,
    error instanceof NpmUpgradeError && error.diagnostic ? `${stage} (${error.diagnostic})` : stage,
    ...formatFailure(error, messages),
    ...statusLines(messages, cliVersion, plugin),
    ...(target ? [`${labels.latest}: ${target}`] : []),
    labels.retry,
  ].join('\n');
}
