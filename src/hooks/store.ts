import { createHash } from 'node:crypto';
import { lstat, mkdir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout } from 'node:timers/promises';

export interface Session<T = Record<string, unknown>> {
  tasks: Record<string, T>;
  active?: string;
}

export interface ClosedTask {
  id: string;
  closed: true;
  closedAt: number;
  turns?: string[];
}

export interface StoreIdentity {
  workspace?: unknown;
  session?: unknown;
}

export interface StoreOptions {
  now?: number;
  stateDir?: string;
  taskBytes?: number;
  totalBytes?: number;
  ttlMs?: number;
}

export interface Unavailable {
  status: 'unavailable';
  gaps: string[];
}

interface StoredRecord<T> {
  session: Session<T>;
  updated: Record<string, number>;
}

export function closeTask(
  session: Session<{ closed?: unknown; turns?: string[] }>,
  rootId: string,
  now = Date.now(),
) {
  if (!Object.hasOwn(session.tasks, rootId) || session.tasks[rootId].closed) return;
  const tombstone: ClosedTask = { id: rootId, closed: true, closedAt: now };
  const aliases = session.tasks[rootId].turns?.filter((turn) => turn !== rootId);
  if (aliases?.length) tombstone.turns = aliases;
  session.tasks[rootId] = tombstone;
  if (session.active === rootId) delete session.active;
}

async function canonical(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if (!object(error) || error.code !== 'ENOENT') throw error;
    return join(await canonical(dirname(path)), basename(path));
  }
}

async function retryBusy<T>(operation: () => T): Promise<T> {
  const deadline = Date.now() + 2000;
  for (;;) {
    try {
      return operation();
    } catch (error) {
      if (
        !object(error) ||
        typeof error.errcode !== 'number' ||
        (error.errcode & 255) !== 5 ||
        Date.now() >= deadline
      )
        throw error;
      await setTimeout(10);
    }
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export async function transact<T = Record<string, unknown>, R = unknown>(
  event: StoreIdentity,
  options: StoreOptions = {},
  callback: (session: Session<T>) => R | Promise<R>,
): Promise<R | Unavailable> {
  let db: DatabaseSync | undefined;
  try {
    if (
      typeof event.workspace !== 'string' ||
      !event.workspace ||
      typeof event.session !== 'string' ||
      !event.session
    ) {
      throw new Error('workspace and main session identity required');
    }
    const now = options.now ?? Date.now();
    const taskBytes = options.taskBytes ?? 2 * 1024 * 1024;
    const totalBytes = options.totalBytes ?? 32 * 1024 * 1024;
    const ttlMs = options.ttlMs ?? 24 * 60 * 60 * 1000;
    const workspace = await canonical(resolve(event.workspace));
    const stateDir = await canonical(
      resolve(options.stateDir ?? join(homedir(), '.local', 'state', 'praxis')),
    );
    const relation = relative(workspace, stateDir);
    if (relation === '' || (relation !== '..' && !relation.startsWith(`..${sep}`))) {
      throw new Error('state directory must be outside business workspace');
    }
    const filename = join(stateDir, 'tasks.sqlite');
    for (const suffix of ['', '-journal', '-wal', '-shm']) {
      const info = await lstat(filename + suffix).catch((error) => {
        if (!object(error) || error.code !== 'ENOENT') throw error;
      });
      if (info && (!info.isFile() || info.isSymbolicLink() || info.size > 2 * totalBytes + 65536)) {
        throw new Error('state file outside safe storage bound');
      }
    }
    await mkdir(stateDir, { recursive: true, mode: 0o700 });
    const database = new DatabaseSync(filename);
    db = database;
    await retryBusy(() => {
      database.exec(
        `PRAGMA auto_vacuum=FULL; PRAGMA max_page_count=${Math.ceil((2 * totalBytes + 65536) / 4096)}`,
      );
      database.exec(
        'CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, data TEXT NOT NULL)',
      );
      database.exec('BEGIN IMMEDIATE');
    });
    const size =
      database.prepare('SELECT length(CAST(data AS BLOB)) AS bytes FROM state WHERE id = 1').get()
        ?.bytes ?? 0;
    if (typeof size !== 'number' || size > totalBytes)
      throw new Error('state data outside total storage bound');
    const stored = database.prepare('SELECT data FROM state WHERE id = 1').get()?.data ?? '{}';
    if (typeof stored !== 'string') throw new Error('invalid stored state');
    const parsed: unknown = JSON.parse(stored);
    if (!object(parsed)) {
      throw new Error('invalid stored state');
    }
    for (const [key, record] of Object.entries(parsed)) {
      if (
        !object(record) ||
        !object(record.session) ||
        !object(record.session.tasks) ||
        !object(record.updated)
      ) {
        throw new Error('invalid stored session');
      }
      for (const rootId of Object.keys(record.session.tasks)) {
        const updated = record.updated[rootId];
        if (typeof updated !== 'number' || !Number.isFinite(updated))
          throw new Error('invalid task expiry');
        if (now - updated >= ttlMs) {
          delete record.session.tasks[rootId];
          delete record.updated[rootId];
          if (record.session.active === rootId) delete record.session.active;
        }
      }
      if (!Object.keys(record.session.tasks).length) delete parsed[key];
    }
    // Task payloads are opaque to storage; only the session envelope is validated here.
    const state = parsed as Record<string, StoredRecord<T>>;
    const key = createHash('sha256')
      .update(JSON.stringify([workspace, event.session]))
      .digest('hex');
    const record = state[key] ?? { session: { tasks: {} }, updated: {} };
    const { session } = record;
    const before = new Map(
      Object.entries(session.tasks).map(([id, task]) => [id, JSON.stringify(task)]),
    );
    const result = await callback(session);
    for (const [rootId, task] of Object.entries(session.tasks)) {
      const data = JSON.stringify(task);
      if (Buffer.byteLength(data) > taskBytes) throw new Error('task storage quota exceeded');
      if (data !== before.get(rootId)) record.updated[rootId] = now;
    }
    for (const rootId of Object.keys(record.updated)) {
      if (!Object.hasOwn(session.tasks, rootId)) delete record.updated[rootId];
    }
    if (Object.keys(session.tasks).length) state[key] = record;
    else delete state[key];
    const data = JSON.stringify(state);
    if (Buffer.byteLength(data) > totalBytes) throw new Error('total storage quota exceeded');
    database.prepare('INSERT OR REPLACE INTO state (id, data) VALUES (1, ?)').run(data);
    await retryBusy(() => database.exec('COMMIT'));
    return result;
  } catch (error) {
    return {
      status: 'unavailable',
      gaps: [`state: ${error instanceof Error ? error.message : String(error)}`],
    };
  } finally {
    db?.close();
  }
}
