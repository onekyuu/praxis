import { execFile } from 'node:child_process';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';

const PACKAGE = '@onekyuu/praxis';
const execFileAsync = promisify(execFile);
const stableVersion = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u;

export interface GlobalPraxis {
  readonly prefix: string;
  readonly packageDirectory: string;
  readonly entry: string;
  readonly version: string;
  readonly identity: string;
}

export class NpmUpgradeError extends Error {
  constructor(
    readonly phase: 'ownership' | 'registry' | 'install' | 'verify',
    readonly diagnostic?: string,
  ) {
    super(phase);
  }
}

export async function verifyGlobalPraxis(runningPackage: string): Promise<GlobalPraxis> {
  try {
    const reportedPrefix = await npmPath(['prefix', '--global']);
    const prefix = await realpath(reportedPrefix);
    const root = await npmPath(['root', '--global', '--prefix', prefix]);
    if ((await realpath(root)) !== globalRoot(prefix)) {
      throw new NpmUpgradeError('ownership');
    }
    const installation = await readGlobalPraxis(prefix);
    if (installation.packageDirectory !== (await realpath(runningPackage))) {
      throw new NpmUpgradeError('ownership');
    }
    return installation;
  } catch (error) {
    if (error instanceof NpmUpgradeError) throw error;
    throw new NpmUpgradeError('ownership');
  }
}

export async function latestPraxisVersion(prefix: string): Promise<string> {
  const json = await runNpm(
    ['view', `${PACKAGE}@latest`, 'version', '--json', '--global', '--prefix', prefix],
    'registry',
  );
  try {
    const result: unknown = JSON.parse(json);
    const version: unknown = Array.isArray(result) && result.length === 1 ? result[0] : result;
    if (isStableVersion(version)) return version;
  } catch {
    // npm must return a single stable version.
  }
  throw new NpmUpgradeError('registry', 'INVALID_VERSION');
}

export function compareVersions(left: string, right: string): number {
  const rightParts = right.split('.');
  for (const [index, value] of left.split('.').entries()) {
    const difference = BigInt(value) - BigInt(rightParts[index]);
    if (difference !== 0n) return difference < 0n ? -1 : 1;
  }
  return 0;
}

export function isStableVersion(version: unknown): version is string {
  return typeof version === 'string' && stableVersion.test(version);
}

export async function recheckGlobalPraxis(approved: GlobalPraxis): Promise<void> {
  const current = await verifyGlobalPraxis(approved.packageDirectory);
  if (
    current.prefix !== approved.prefix ||
    current.version !== approved.version ||
    current.identity !== approved.identity
  ) {
    throw new NpmUpgradeError('ownership', 'UPGRADE_PREVIEW_CHANGED');
  }
}

export async function installGlobalPraxis(
  installation: GlobalPraxis,
  version: string,
): Promise<GlobalPraxis> {
  await runNpm(
    ['install', '--global', '--prefix', installation.prefix, `${PACKAGE}@${version}`],
    'install',
  );
  const installed = await readGlobalPraxis(installation.prefix).catch(() => undefined);
  if (installed?.version !== version) {
    throw new NpmUpgradeError('verify');
  }
  return installed;
}

export async function readGlobalPraxis(prefix: string): Promise<GlobalPraxis> {
  const packageDirectory = join(globalRoot(prefix), PACKAGE);
  const entry = join(packageDirectory, 'dist', 'index.js');
  const packageStat = await lstat(packageDirectory);
  const manifestPath = join(packageDirectory, 'package.json');
  if (
    !packageStat.isDirectory() ||
    (await realpath(packageDirectory)) !== packageDirectory ||
    !(await lstat(manifestPath)).isFile() ||
    !(await lstat(entry)).isFile() ||
    (await realpath(entry)) !== entry ||
    !(await hasGlobalEntry(prefix, entry))
  ) {
    throw new NpmUpgradeError('ownership');
  }
  const manifest: unknown = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (
    typeof manifest !== 'object' ||
    manifest === null ||
    !('name' in manifest) ||
    manifest.name !== PACKAGE ||
    !('version' in manifest) ||
    !isStableVersion(manifest.version) ||
    !('bin' in manifest) ||
    typeof manifest.bin !== 'object' ||
    manifest.bin === null ||
    !('praxis' in manifest.bin) ||
    (manifest.bin.praxis !== 'dist/index.js' && manifest.bin.praxis !== './dist/index.js')
  ) {
    throw new NpmUpgradeError('ownership');
  }
  return {
    prefix,
    packageDirectory,
    entry,
    version: manifest.version,
    identity: `${packageStat.dev}:${packageStat.ino}`,
  };
}

function globalRoot(prefix: string): string {
  return process.platform === 'win32'
    ? join(prefix, 'node_modules')
    : join(prefix, 'lib', 'node_modules');
}

async function hasGlobalEntry(prefix: string, entry: string): Promise<boolean> {
  if (process.platform === 'win32') {
    const shim = join(prefix, 'praxis.cmd');
    return (
      (await lstat(shim)).isFile() &&
      /"%dp0%\\node_modules\\@onekyuu\\praxis\\dist\\index\.js"/iu.test(
        await readFile(shim, 'utf8'),
      )
    );
  }
  return (await realpath(join(prefix, 'bin', 'praxis'))) === entry;
}

async function npmPath(args: string[]): Promise<string> {
  const output = (await runNpm(args, 'ownership')).trim();
  if (!isAbsolute(output) || /[\r\n]/u.test(output)) throw new NpmUpgradeError('ownership');
  return output;
}

async function runNpm(args: string[], phase: NpmUpgradeError['phase']): Promise<string> {
  try {
    // Node's Windows distribution supplies npm as a .cmd shim for this JavaScript entry.
    const result =
      process.platform === 'win32'
        ? await execFileAsync(process.execPath, [
            join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
            ...args,
          ])
        : await execFileAsync('npm', args);
    return result.stdout;
  } catch (error) {
    const stderr =
      error instanceof Error && 'stderr' in error && typeof error.stderr === 'string'
        ? error.stderr
        : '';
    const diagnostic = /^npm (?:error|ERR!) code ([A-Z][A-Z0-9_]+)\s*$/m.exec(stderr)?.[1];
    throw new NpmUpgradeError(phase, diagnostic);
  }
}
