import { additionalContext } from './reminder.js';

console.log(
  JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext } }),
);
