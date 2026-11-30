import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { marketplaceName } from '../distribution.js';

type State = 'available' | 'pending-trust' | 'disabled' | 'unknown';

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sameCommand(hook: Record<string, unknown>, command: string): boolean {
  if (hook.command === command) return true;
  // hooks/list expands PLUGIN_ROOT to the active cache, which can differ from the marketplace.
  if (typeof hook.sourcePath !== 'string' || !isAbsolute(hook.sourcePath)) return false;
  const plugin = dirname(dirname(hook.sourcePath));
  return (
    join(plugin, 'hooks/hooks.json') === hook.sourcePath &&
    hook.command === command.replaceAll('${PLUGIN_ROOT}', () => plugin)
  );
}

export function codexHookState(response: unknown, cwd: string, definitions: unknown): State {
  if (!object(response) || !Array.isArray(response.data) || !object(definitions)) return 'unknown';
  const entry = response.data.find((row: unknown) => object(row) && row.cwd === cwd);
  if (
    !object(entry) ||
    !Array.isArray(entry.errors) ||
    entry.errors.length ||
    !Array.isArray(entry.hooks)
  )
    return 'unknown';
  const installed = entry.hooks.filter(
    (hook: unknown): hook is Record<string, unknown> =>
      object(hook) && hook.source === 'plugin' && hook.pluginId === 'praxis@' + marketplaceName,
  );
  const states: State[] = [];
  for (const [event, groups] of Object.entries(definitions)) {
    if (!Array.isArray(groups)) return 'unknown';
    for (const group of groups) {
      if (!object(group) || !Array.isArray(group.hooks)) return 'unknown';
      for (const handler of group.hooks) {
        if (!object(handler) || handler.type !== 'command' || typeof handler.command !== 'string')
          return 'unknown';
        const matches = installed.filter(
          (hook) =>
            hook.eventName === event[0]?.toLowerCase() + event.slice(1) &&
            (hook.matcher ?? '') === (group.matcher ?? '') &&
            hook.handlerType === 'command' &&
            sameCommand(hook, String(handler.command)),
        );
        if (matches.length !== 1) return 'unknown';
        const { enabled, trustStatus } = matches[0];
        if (typeof enabled !== 'boolean') return 'unknown';
        if (!enabled) states.push('disabled');
        else if (trustStatus === 'untrusted' || trustStatus === 'modified')
          states.push('pending-trust');
        else if (trustStatus === 'trusted' || trustStatus === 'managed') states.push('available');
        else return 'unknown';
      }
    }
  }
  if (!states.length || installed.length !== states.length) return 'unknown';
  if (states.includes('disabled')) return 'disabled';
  return states.includes('pending-trust') ? 'pending-trust' : 'available';
}

// The plugin CLI lists enablement only. hooks/list returns the current workspace's
// loaded definitions, their source, individual enablement and trust decisions.
function listHooks(cwd: string): Promise<unknown> {
  return new Promise((resolve) => {
    const child = spawn('codex', ['app-server', '--listen', 'stdio://'], {
      cwd,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const timeout = setTimeout(() => finish(undefined), 4000);
    function finish(result: unknown) {
      clearTimeout(timeout);
      child.kill('SIGKILL');
      resolve(result);
    }
    function send(frame: object) {
      child.stdin.write(JSON.stringify(frame) + '\n');
    }
    child.on('error', () => finish(undefined));
    child.on('close', () => finish(undefined));
    child.stdin.on('error', () => finish(undefined));
    child.stdout.setEncoding('utf8');
    let buffer = '';
    let bytes = 0;
    child.stdout.on('data', (chunk: string) => {
      bytes += Buffer.byteLength(chunk);
      if (bytes > 2 * 1024 * 1024) return finish(undefined);
      buffer += chunk;
      const frames = buffer.split('\n');
      buffer = frames.pop() ?? '';
      for (const frame of frames) {
        let message: unknown;
        try {
          message = JSON.parse(frame);
        } catch {
          return finish(undefined);
        }
        if (!object(message)) continue;
        if (message.id === 1) {
          if (!object(message.result)) return finish(undefined);
          send({ method: 'initialized' });
          send({ id: 2, method: 'hooks/list', params: { cwds: [cwd] } });
        } else if (message.id === 2) return finish(message.result);
      }
    });
    send({
      id: 1,
      method: 'initialize',
      params: {
        clientInfo: { name: 'praxis', version: '1' },
        capabilities: { experimentalApi: true },
      },
    });
  });
}

export async function readCodexHookState(
  pluginDirectory: string,
  cwd = process.cwd(),
): Promise<State> {
  try {
    const definitions: unknown = JSON.parse(
      await readFile(join(pluginDirectory, 'hooks/hooks.json'), 'utf8'),
    );
    if (!object(definitions)) return 'unknown';
    return codexHookState(await listHooks(cwd), cwd, definitions.hooks);
  } catch {
    return 'unknown';
  }
}
