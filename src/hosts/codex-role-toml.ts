import { parseTOML, type AST } from 'toml-eslint-parser';

const modelFields = ['model', 'model_reasoning_effort'] as const;
type ModelField = (typeof modelFields)[number];

type RoleField = ModelField | 'name' | 'description' | 'developer_instructions';
type StringField = { entry: AST.TOMLKeyValue; value: AST.TOMLStringValue };

export interface CodexRoleToml {
  readonly text: string;
  readonly root: AST.TOMLTopLevelTable;
}

export function parseCodexRoleToml(text: string): CodexRoleToml {
  return { text, root: parseTOML(text, { tomlVersion: '1.0' }).body[0] };
}

function keyPart(part: AST.TOMLBare | AST.TOMLQuoted): string {
  return part.type === 'TOMLBare' ? part.name : part.value;
}

function stringField(document: CodexRoleToml, field: RoleField): StringField | undefined {
  const entry = document.root.body.find(({ key }) => keyPart(key.keys[0]) === field);
  if (entry === undefined) return undefined;
  if (
    entry.type !== 'TOMLKeyValue' ||
    entry.key.keys.length !== 1 ||
    entry.value.type !== 'TOMLValue' ||
    entry.value.kind !== 'string' ||
    entry.value.value.trim().length === 0
  ) {
    throw new Error(`Expected a non-empty Codex role field: ${field}.`);
  }
  return { entry, value: entry.value };
}

export function codexRoleName(document: CodexRoleToml): string | undefined {
  return stringField(document, 'name')?.value.value.trim();
}

export function codexRoleSettings(document: CodexRoleToml) {
  for (const field of ['description', 'developer_instructions'] as const) {
    if (stringField(document, field) === undefined) {
      throw new Error(`Missing required Codex role field: ${field}.`);
    }
  }
  return {
    model: stringField(document, 'model')?.value.value,
    effort: stringField(document, 'model_reasoning_effort')?.value.value,
  };
}

export function legacyCodexRoleFiles(
  document: CodexRoleToml,
): ReadonlyMap<string, string | undefined> {
  const declarations = new Map<string, string | undefined>();
  function record(keys: string[], value?: AST.TOMLContentNode): void {
    const [table, name, field] = keys;
    if (table !== 'agents') return;
    if (name !== undefined && !declarations.has(name)) declarations.set(name, undefined);
    if (value?.type === 'TOMLInlineTable' && keys.length < 3) {
      for (const entry of value.body)
        record([...keys, ...entry.key.keys.map(keyPart)], entry.value);
    }
    if (
      name !== undefined &&
      keys.length === 3 &&
      field === 'config_file' &&
      value?.type === 'TOMLValue' &&
      value.kind === 'string' &&
      value.value.length > 0
    ) {
      declarations.set(name, value.value);
    }
  }

  for (const entry of document.root.body) {
    const keys = entry.key.keys.map(keyPart);
    if (entry.type === 'TOMLKeyValue') {
      record(keys, entry.value);
    } else if (keys[0] === 'agents') {
      record(keys);
      for (const assignment of entry.body) {
        record([...keys, ...assignment.key.keys.map(keyPart)], assignment.value);
      }
    }
  }
  return declarations;
}

interface TextEdit {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
}

export function editCodexRoleToml(
  document: CodexRoleToml,
  values: Partial<Record<ModelField, string | null>>,
): string {
  const { text, root } = document;
  const edits: TextEdit[] = [];
  const additions: string[] = [];

  for (const field of modelFields) {
    const next = values[field];
    if (next === undefined) continue;
    const existing = stringField(document, field);
    if (existing === undefined) {
      if (next !== null) additions.push(`${field} = ${JSON.stringify(next)}`);
    } else if (next === null) {
      edits.push(removeAssignment(text, existing.entry));
    } else if (existing.value.value !== next) {
      const [start, end] = existing.value.range;
      edits.push({ start, end, replacement: JSON.stringify(next) });
    }
  }

  if (additions.length > 0) {
    const newline = text.match(/\r?\n/u)?.[0] ?? '\n';
    const lastAssignment = root.body.findLast((entry) => entry.type === 'TOMLKeyValue');
    const afterLastAssignment = text.indexOf('\n', lastAssignment?.range[1] ?? 0);
    const start = afterLastAssignment === -1 ? text.length : afterLastAssignment + 1;
    const lines = additions.join(newline);
    const replacement = afterLastAssignment === -1 ? `${newline}${lines}` : `${lines}${newline}`;
    edits.push({ start, end: start, replacement });
  }

  const after = edits
    .sort((left, right) => right.start - left.start)
    .reduce(
      (result, edit) => result.slice(0, edit.start) + edit.replacement + result.slice(edit.end),
      text,
    );
  if (after !== text) parseCodexRoleToml(after);
  return after;
}

function removeAssignment(text: string, entry: AST.TOMLKeyValue): TextEdit {
  const [start, end] = entry.range;
  const newline = text.indexOf('\n', end);
  const nextLine = newline === -1 ? text.length : newline + 1;
  if (text.slice(end, nextLine).trimStart().startsWith('#')) {
    return { start, end, replacement: '' };
  }
  return { start: text.lastIndexOf('\n', start - 1) + 1, end: nextLine, replacement: '' };
}
