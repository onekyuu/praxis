import { additionalContext } from './reminder.js';

interface StartEvent {
  systemPrompt: string;
  systemPromptOptions?: { sections: Record<string, string>; forceSystemPrompt?: string };
}

// Pi supplies the extension API. Keep the reminder in its own replayable prompt section.
export default function praxis(pi: {
  on(
    event: 'before_agent_start',
    handler: (event: StartEvent) => void | { systemPrompt: string },
  ): void;
}) {
  pi.on('before_agent_start', ({ systemPromptOptions, systemPrompt }) => {
    if (!systemPromptOptions?.sections || systemPromptOptions.forceSystemPrompt !== undefined) {
      return { systemPrompt: systemPrompt + '\n\n' + additionalContext };
    }
    systemPromptOptions.sections.praxis = additionalContext;
  });
}
