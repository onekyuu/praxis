import { isHostError } from './adapter.js';
import type { HostAction } from '../contracts.js';
import type { InstallHostStatus } from './host-status.js';

export type InstallStep =
  | 'generate'
  | 'publish'
  | 'attach'
  | 'record-attachment'
  | 'uninstall-host'
  | 'unregister-source'
  | 'remove-files';
export type InstallRemaining = {
  readonly targetDirectory: string;
  readonly deployment: 'absent' | 'previous' | 'pending' | 'attached' | 'retained' | 'unverified';
  readonly backupDirectory?: string;
};

export class InstallationFailure extends Error {
  readonly code: string;
  readonly action: HostAction | 'list-sources' | 'list-plugins' | 'enable-plugin' | undefined;
  readonly nextAction: 'retry-install' | 'retry-uninstall' | 'restore-backup' | 'inspect-target';

  constructor(
    readonly step: InstallStep,
    readonly remaining: InstallRemaining,
    cause: unknown,
    readonly host?: InstallHostStatus,
  ) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(`Installation failed at ${step}: ${reason}`, { cause });
    this.name = 'InstallationFailure';
    this.code =
      cause instanceof Error && 'code' in cause && typeof cause.code === 'string'
        ? cause.code
        : 'INSTALL_FAILED';
    this.action = isHostError(cause) ? cause.action : undefined;
    if (remaining.backupDirectory) {
      this.nextAction = 'restore-backup';
    } else if (remaining.deployment === 'unverified' || this.code === 'SOURCE_CONFLICT') {
      this.nextAction = 'inspect-target';
    } else if (
      step === 'uninstall-host' ||
      step === 'unregister-source' ||
      step === 'remove-files'
    ) {
      this.nextAction = 'retry-uninstall';
    } else {
      this.nextAction = 'retry-install';
    }
  }
}

export class InstallApplyError extends Error {
  constructor(
    readonly code:
      | 'INSTALL_BLOCKED'
      | 'INSTALL_PREVIEW_CHANGED'
      | 'INVALID_TARGET'
      | 'TARGET_UNOWNED'
      | 'SOURCE_CONFLICT'
      | 'UNKNOWN_CLIENT',
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'InstallApplyError';
  }
}
