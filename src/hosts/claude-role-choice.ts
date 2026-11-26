import type { ModelCapability } from '../role-models/operations.js';

export function requireClaudeRoleChoice(
  nativeRole: string,
  model: string,
  effort: string | undefined,
  capabilities: readonly ModelCapability[],
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (effort !== undefined && !['low', 'medium', 'high', 'xhigh', 'max'].includes(effort)) {
    throw new Error(`Unsupported Claude Code effort for ${nativeRole}: ${effort}.`);
  }
  if (/^(1|true|yes|on)$/i.test(env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE ?? '')) {
    const forced = env.CLAUDE_CODE_SUBAGENT_MODEL || 'inherit';
    if (forced !== model) {
      throw new Error(
        `${nativeRole}: CLAUDE_CODE_SUBAGENT_MODEL_FORCE selects ${forced}, requested ${model}.`,
      );
    }
  }
  if (effort && env.CLAUDE_CODE_EFFORT_LEVEL && effort !== env.CLAUDE_CODE_EFFORT_LEVEL) {
    throw new Error(
      `${nativeRole}: CLAUDE_CODE_EFFORT_LEVEL selects ${env.CLAUDE_CODE_EFFORT_LEVEL}, requested ${effort}.`,
    );
  }
  if (
    !capabilities.some(
      (choice) =>
        choice.model === model &&
        choice.effort === effort &&
        (choice.source === 'session-tool' || choice.source === 'session-run'),
    )
  ) {
    throw new Error(
      `No current Claude Code session evidence for ${nativeRole}: ${[model, effort].filter(Boolean).join(' / ')}.`,
    );
  }
}
