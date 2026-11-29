import { handleCodexHook } from './codex-adapter.js';
import { runHostHook } from './host-input.js';

await runHostHook((input) => handleCodexHook(input, { stateDir: process.env.PRAXIS_STATE_DIR }));
