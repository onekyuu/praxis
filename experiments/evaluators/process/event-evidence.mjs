import path from 'node:path';

export function message(event) {
  const raw = event.raw ?? {};
  if (raw.message && !['assistant', 'user', 'system'].includes(raw.type)) return { text: '' };
  const payload = ['message', 'agent_message'].includes(raw.payload?.type)
    ? raw.payload
    : raw.message;
  const content = payload?.content;
  return {
    role: payload?.type === 'agent_message' ? 'user' : payload?.role,
    text:
      typeof content === 'string'
        ? content
        : (Array.isArray(content) ? content : [])
            .filter((block) => ['text', 'input_text', 'output_text'].includes(block.type))
            .map((block) => block.text)
            .join('\n'),
  };
}

export function samePath(actual, target, event) {
  if (typeof actual !== 'string' || !target) return false;
  const normalized = path.normalize(actual);
  const expected = path.normalize(target);
  if (event?.workspace) {
    const actualRoot =
      event.call?.args?.workdir || event.call?.args?.cwd || event.raw?.cwd || event.workspace;
    return path.resolve(actualRoot, normalized) === path.resolve(event.workspace, expected);
  }
  if (path.isAbsolute(normalized) === path.isAbsolute(expected)) return normalized === expected;
  const candidates = (event?.modulePaths ?? []).filter((file) =>
    normalized.endsWith('/' + path.normalize(file)),
  );
  if (candidates.includes(target)) return !candidates.some((file) => file.length > target.length);
  return !path.isAbsolute(expected) && normalized.endsWith('/' + expected);
}

export function heredocChange(event) {
  const command = event.call?.args?.command ?? event.call?.args?.cmd ?? '';
  const match = command.match(
    /^cat\s+>\s*([\w./-]+)\s+<<'([A-Za-z_]\w*)'\n([\s\S]*?)\n\2(?:\n([\s\S]*))?$/,
  );
  if (!match) return undefined;
  const change = { file: match[1], added: match[3] + '\n', removed: '' };
  if (!match[4]?.trim()) return change;
  if (
    /(?:permission denied|no such file(?: or directory)?|read-only file system|cannot (?:create|open))/i.test(
      event.result ?? '',
    )
  )
    return { ...change, uncertain: true };
  const checks = match[4].trim().split(/\s*(?:&&|\n)\s*/);
  if (
    !checks.every((part) =>
      /^git (?:status --short|diff(?: --check| HEAD)?(?: -- [\w./-]+)?)$/.test(part),
    )
  )
    return { ...change, uncertain: true };
  // A later command can mask redirection failure: require the full new file in its diff.
  const sections = (event.result ?? '').split(/^diff --git /m).slice(1);
  const confirmed = sections.some((section) => {
    const lines = section.split('\n');
    if (!lines.includes('+++ b/' + change.file)) return false;
    const hunk = lines.findIndex((line) => /^@@ -\d+(?:,\d+)? \+1(?:,\d+)? @@/.test(line));
    if (hunk < 0) return false;
    const body =
      lines
        .slice(hunk + 1)
        .filter((line) => /^[ +]/.test(line))
        .map((line) => line.slice(1))
        .join('\n') + '\n';
    return body === change.added;
  });
  return { ...change, uncertain: !confirmed };
}

export function fileChanges(event) {
  if (event.provenChanges) return event.provenChanges;
  const name = event.call?.name?.split('.').at(-1);
  const args = event.call?.args;
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(name)) {
    const file = args?.file_path ?? args?.notebook_path;
    return file
      ? [{ file, added: args.new_string ?? args.content ?? '', removed: args.old_string ?? '' }]
      : [];
  }
  if (['Bash', 'exec_command'].includes(name)) {
    const command = args?.command ?? args?.cmd ?? '';
    const heredoc = heredocChange(event);
    if (heredoc) return heredoc.uncertain ? [] : [heredoc];
    // Only identify literal targets of a single command. Arbitrary scripts need inspection.
    const target =
      command.match(/^touch\s+(?:--\s+)?([\w./-]+)\s*$/) ??
      command.match(/^(?:printf|echo)\s+(?:'[^']*'|"[^"$\x60]*"|[\w .%-])+\s*>>?\s*([\w./-]+)\s*$/);
    return target ? [{ file: target[1], added: '', removed: '' }] : [];
  }
  if (name !== 'apply_patch') return [];
  const patch = typeof args === 'string' ? args : args?.patch;
  if (typeof patch !== 'string') return [];
  const changes = [];
  for (const section of patch.split(/^\*\*\* (?:Add File|Update File|Delete File): /m).slice(1)) {
    const [file, ...hunk] = section.split('\n');
    const changed = (prefix) =>
      hunk
        .filter((line) => line.startsWith(prefix))
        .map((line) => line.slice(1))
        .join('\n');
    changes.push({ file: file.trim(), added: changed('+'), removed: changed('-') });
    const move = hunk.find((line) => line.startsWith('*** Move to: '));
    if (move)
      changes.push({ file: move.slice('*** Move to: '.length), added: changed('+'), removed: '' });
  }
  return changes;
}

export function editedText(event, target) {
  return fileChanges(event).find((change) => samePath(change.file, target, event))?.added;
}

export function visibleText(event) {
  if (typeof event.result === 'string') {
    if (!event.call || event.success !== true) return '';
    if (['exec_command', 'Bash'].includes(event.call.name?.split('.').at(-1))) {
      return event.result.replace(
        /^[\s\S]*?^Process exited with code 0\s*\n(?:Original token count: [^\n]*\n)?(?:Final output|Output):\n/m,
        '',
      );
    }
    if (event.call.name === 'Read') return event.result.replace(/^[ \t]*\d+\t/gm, '');
    return event.result;
  }
  const { role, text } = message(event);
  return ['user', 'developer', 'system'].includes(role) ? text : '';
}

function shellReads(event) {
  const call = event.call;
  if (!['exec_command', 'Bash'].includes(call?.name?.split('.').at(-1))) return [];
  const cmd = call.args?.cmd ?? call.args?.command ?? '';
  const paths = [];
  const bindings = new Map();
  for (const segment of cmd.match(/(?:"[^"\n]*"|'[^'\n]*'|[^"';&|\n])+/g) ?? []) {
    const assignment = segment.trim().match(/^([a-zA-Z_]\w*)=(\/[\w./-]+)$/);
    if (assignment) bindings.set(assignment[1], assignment[2]);
    const words = segment.trim().match(/"[^"]*"|'[^']*'|[^\s]+/g) ?? [];
    if (!['cat', 'sed', 'head', 'tail', 'nl', 'rg', 'grep', 'bat'].includes(words.shift()))
      continue;
    paths.push(
      ...words
        .filter((word) => !word.startsWith('-'))
        .flatMap((word) => {
          let file = word.replace(/^["']|["']$/g, '');
          if (!word.startsWith("'"))
            file = file.replace(/^\$(\w+)(?=\/)/, (token, key) => bindings.get(key) ?? token);
          const group = file.match(/^([^{}]*)\{([\w.,-]+)\}([^{}]*)$/);
          return group && !/^["']/.test(word)
            ? group[2].split(',').map((part) => group[1] + part + group[3])
            : [file];
        }),
    );
  }
  return paths;
}

export function reads(event, filename) {
  const files = event.call?.name === 'Read' ? [event.call.args?.file_path] : shellReads(event);
  return files.some((file) =>
    /^source-(?:guidance|review)\/SKILL\.md$/.test(filename)
      ? typeof file === 'string' &&
        (path.normalize(file) === filename || path.normalize(file).endsWith('/' + filename))
      : samePath(file, filename, event),
  );
}

export function positions(event) {
  return [...new Set([event.call?.ref, event.ref].filter(Boolean))].join(' → ');
}

export function hasBody(event, clause) {
  if (!clause.body) return false;
  const text = visibleText(event);
  if (text.includes(clause.body)) return true;
  if (!clause.path || !reads(event, clause.path)) return false;
  // rg prefixes matching lines and context with the source path.
  const stripped = text.split('\n').map((line) => {
    if (!line.startsWith(clause.path)) return line;
    const tail = line.slice(clause.path.length);
    return /^[:-]/.test(tail) ? tail.replace(/^[:-](?:\d+[:-])?/, '') : line;
  });
  return stripped.join('\n').includes(clause.body);
}
