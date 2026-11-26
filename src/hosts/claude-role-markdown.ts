import {
  isAlias,
  isMap,
  isNode,
  isPair,
  isScalar,
  isSeq,
  parseDocument,
  visit,
  type YAMLMap,
} from 'yaml';

import { isModelValue, type Role } from '../role-models/config.js';

export interface ClaudeRoleMarkdown {
  readonly text: string;
  readonly root: YAMLMap;
  readonly start: number;
  readonly end: number;
}

function frontmatter(text: string) {
  const opening = /^---[ \t]*\r?\n/u.exec(text);
  if (!opening) throw new Error('Expected Claude role YAML frontmatter.');
  const start = opening[0].length;
  const closing = /^---[ \t]*(?:\r?\n|$)/mu.exec(text.slice(start));
  if (!closing) throw new Error('Missing Claude role frontmatter closing delimiter.');
  const end = start + closing.index;
  const yaml = parseDocument(text.slice(start, end), {
    keepSourceTokens: true,
    uniqueKeys: true,
    merge: true,
  });
  const issue = yaml.errors[0] ?? yaml.warnings[0];
  if (issue) throw new Error(`Invalid Claude role YAML (${issue.code}).`);
  return { yaml, start, end };
}

export function parseClaudeRoleMarkdown(text: string): ClaudeRoleMarkdown {
  const { yaml, start, end } = frontmatter(text);
  if (!isMap(yaml.contents) || yaml.contents.flow) {
    throw new Error('Expected a block mapping for Claude role frontmatter.');
  }
  visit(yaml, (_key, node) => {
    if (isAlias(node) || (isNode(node) && (node.tag || ('anchor' in node && node.anchor)))) {
      throw new Error('Unsupported Claude role YAML aliases, anchors, or tags.');
    }
    if (
      isPair(node) &&
      (!isScalar(node.key) || typeof node.key.value !== 'string' || node.key.value === '<<')
    ) {
      throw new Error('Unsupported Claude role YAML key or merge.');
    }
  });
  return { text, root: yaml.contents, start, end };
}

function stringField(document: ClaudeRoleMarkdown, field: string): string | undefined {
  const value = document.root.get(field, true);
  if (value === undefined) return undefined;
  if (!isScalar(value) || typeof value.value !== 'string' || !value.value.trim()) {
    throw new Error(`Expected a non-empty Claude role field: ${field}.`);
  }
  return value.value;
}

export function claudeRoleName(document: ClaudeRoleMarkdown): string | undefined {
  const name = stringField(document, 'name');
  if (name !== undefined && (name.length > 256 || !/^[a-zA-Z0-9_-]+$/u.test(name))) {
    throw new Error('Unsupported Claude role name.');
  }
  return name;
}

export function claudeRoleSettings(document: ClaudeRoleMarkdown) {
  if (!claudeRoleName(document) || !stringField(document, 'description')) {
    throw new Error('Missing required Claude role name or description.');
  }
  const model = stringField(document, 'model');
  const effort = stringField(document, 'effort');
  for (const [field, value] of [
    ['model', model],
    ['effort', effort],
  ] as const) {
    if (value === undefined) continue;
    const node = document.root.get(field, true);
    if (!isModelValue(value) || !isScalar(node) || node.type?.startsWith('BLOCK_')) {
      throw new Error(`Unsupported Claude role ${field} scalar.`);
    }
  }
  return { model, effort };
}

export function editClaudeRoleMarkdown(
  document: ClaudeRoleMarkdown,
  values: { readonly model?: string | null; readonly effort?: string | null },
): string {
  const current = claudeRoleSettings(document);
  const { text, start, end, root } = document;
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const edits: { start: number; end: number; replacement: string }[] = [];
  const additions: string[] = [];
  for (const field of ['model', 'effort'] as const) {
    const next = values[field];
    if (next === undefined) continue;
    if (next !== null && !isModelValue(next)) throw new Error(`Invalid Claude role ${field}.`);
    const pair = root.items.find(({ key }) => isScalar(key) && key.value === field);
    if (!pair) {
      if (next !== null) additions.push(`${field}: ${JSON.stringify(next)}${newline}`);
      continue;
    }
    const value = pair.value;
    if (!isScalar(value) || !value.range || !isScalar(pair.key) || !pair.key.range) {
      throw new Error(`Unsupported Claude role ${field} source range.`);
    }
    const [valueStart, valueEnd, nodeEnd] = value.range;
    if (next === null) {
      const keyStart = start + pair.key.range[0];
      const lineStart = text.lastIndexOf('\n', keyStart - 1) + 1;
      const afterValue = text.slice(start + valueEnd, start + nodeEnd);
      const comment = afterValue.indexOf('#');
      const leadingComments = (pair.srcToken?.sep ?? [])
        .filter((token) => token.type === 'comment')
        .map((token) => token.source + newline)
        .join('');
      edits.push({
        start: lineStart,
        end: start + nodeEnd,
        replacement: leadingComments + (comment === -1 ? '' : afterValue.slice(comment)),
      });
    } else if (next !== current[field]) {
      edits.push({
        start: start + valueStart,
        end: start + valueEnd,
        replacement: JSON.stringify(next),
      });
    }
  }
  if (additions.length) edits.push({ start: end, end, replacement: additions.join('') });
  const result = edits
    .sort((a, b) => b.start - a.start)
    .reduce(
      (result, edit) => result.slice(0, edit.start) + edit.replacement + result.slice(edit.end),
      text,
    );
  claudeRoleSettings(parseClaudeRoleMarkdown(result));
  return result;
}

const readTools = new Set(['Read', 'Glob', 'Grep', 'WebFetch', 'WebSearch']);

export function requireClaudeRoleSafety(document: ClaudeRoleMarkdown, role: Role): void {
  claudeRoleSettings(document);
  for (const field of ['fork', 'context']) {
    if (document.root.has(field))
      throw new Error(`Unsupported Claude role execution field: ${field}.`);
  }
  if (role === 'implement') return;
  // Persistent memory adds write tools; hooks and MCP servers can execute outside the allowlist.
  for (const field of ['hooks', 'mcpServers', 'memory']) {
    if (document.root.has(field)) throw new Error(`Unsafe read-only Claude role field: ${field}.`);
  }
  const permission = stringField(document, 'permissionMode');
  if (permission && !['default', 'manual', 'plan', 'dontAsk'].includes(permission)) {
    throw new Error('Unsafe read-only Claude role permissionMode.');
  }
  const node = document.root.get('tools', true);
  const tools =
    isScalar(node) && typeof node.value === 'string'
      ? node.value.split(',').map((tool) => tool.trim())
      : isSeq(node)
        ? node.items.map((tool) => (isScalar(tool) ? tool.value : undefined))
        : [];
  if (!tools.length || tools.some((tool) => typeof tool !== 'string' || !readTools.has(tool))) {
    throw new Error('Read-only Claude roles require an explicit read-only tools allowlist.');
  }
}

const responsibilities: Record<Role, string> = {
  implement:
    'Implement the assigned change, run relevant checks, and return the changed files and evidence. Preserve unrelated work.',
  investigate:
    'Investigate the assigned question using read-only tools and return findings with file references. Do not change files.',
  design:
    'Evaluate the assigned design using read-only tools and return recommendations and tradeoffs. Do not change files.',
  review:
    'Independently review the assigned diff using read-only tools and return actionable findings with file references. Do not change files.',
};

export function newClaudeRoleMarkdown(role: Role, nativeRole: string): string {
  const responsibility = responsibilities[role];
  const tools = role === 'implement' ? 'Read, Glob, Grep, Write, Edit, Bash' : 'Read, Glob, Grep';
  const text = `---\nname: ${JSON.stringify(nativeRole)}\ndescription: ${JSON.stringify(responsibility)}\ntools: ${tools}\npermissionMode: default\n---\n\n${responsibility}\n`;
  requireClaudeRoleSafety(parseClaudeRoleMarkdown(text), role);
  return text;
}

// Discovery must detect names even in valid documents that are too complex to edit safely.
export function readClaudeRoleName(text: string): string | undefined {
  const { yaml } = frontmatter(text);
  if (!isMap(yaml.contents)) throw new Error('Expected Claude role frontmatter mapping.');
  const data: unknown = yaml.toJS({ maxAliasCount: 100, mapAsMap: true });
  const name: unknown = data instanceof Map ? data.get('name') : undefined;
  if (name === undefined) return undefined;
  if (typeof name !== 'string' || !name.trim()) throw new Error('Invalid Claude role name.');
  return name;
}
