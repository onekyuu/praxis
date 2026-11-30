import { handleClaudeCodeHook } from './claude-code-adapter.js';
import { runHostHook } from './host-input.js';

await runHostHook(handleClaudeCodeHook);
