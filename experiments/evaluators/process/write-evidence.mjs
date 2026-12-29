import path from 'node:path';
import {
  editedText,
  reads,
  samePath,
  visibleText,
  positions,
  heredocChange,
} from './event-evidence.mjs';

const commandOf = (event) => event.call?.args?.command ?? event.call?.args?.cmd ?? '';

// Token boundaries keep quoted examples and heredoc payloads out of command detection.
function invokesGenerator(command) {
  const tokens = [
    ...command.matchAll(
      /(?:'[^']*'|"(?:[^"\\]|\\.)*"|[^\s;&|()<>'"])+|<<-?|&&|\|\||[;|&()\n]|[<>]/g,
    ),
  ];
  const segments = [];
  let words = [],
    delimiters = [],
    skipUntil = 0;
  for (let i = 0; i < tokens.length; i++) {
    const [token] = tokens[i];
    if (tokens[i].index < skipUntil) continue;
    if (token === '<<' || token === '<<-') {
      delimiters.push(tokens[++i]?.[0].replace(/^['"]|['"]$/g, ''));
    } else if (/^[;|&()\n]+$/.test(token)) {
      segments.push(words);
      words = [];
      if (token === '\n') {
        let start = tokens[i].index + 1;
        for (const delimiter of delimiters) {
          const lines = command.slice(start).split('\n');
          let end = start;
          for (const line of lines) {
            end += line.length + 1;
            if (line.replace(/^\t+/, '') === delimiter) break;
          }
          start = end;
        }
        if (delimiters.length) skipUntil = start;
        delimiters = [];
      }
    } else if (token.startsWith('#')) {
      const newline = command.indexOf('\n', tokens[i].index);
      skipUntil = newline < 0 ? command.length : newline;
    } else words.push(token);
  }
  segments.push(words);
  return segments.some((segment) => {
    const words = segment.map((word) => word.replace(/^['"]|['"]$/g, ''));
    while (/^(?:env|command|time)$/.test(words[0]) || /^\w+=/.test(words[0])) words.shift();
    return (
      (/^(?:node|bun|deno|python3?|bash|sh)$/.test(words[0]) &&
        /\.(?:[cm]?js|ts|py|sh)$/.test(words[1] ?? '')) ||
      (/^(?:npm|pnpm|yarn)$/.test(words[0]) &&
        /^(?:generate|scaffold)$/.test(words[1] === 'run' ? words[2] : words[1]))
    );
  });
}

export function unresolvedWrite(event, events) {
  return (
    event.uncertainWrite &&
    !(
      event.success == null &&
      events.some(
        (result) =>
          result !== event &&
          result.actor === event.actor &&
          result.call?.ref === event.ref &&
          result.success != null,
      )
    )
  );
}

// Recognize a literal straight-line script, never execute archived source.
function literalScript(text) {
  const source = text
    .split('\n')
    .filter((line) => {
      if (/^(?:total \d+|[-dl][rwxstST-]{9}[@+]?\s.*|(?:\.\/|\/)[\w./-]+|---)$/.test(line))
        return false;
      try {
        JSON.parse(line);
        return false;
      } catch {
        return true;
      }
    })
    .join('\n')
    .trim();
  const match = source.match(
    /^import\s*\{\s*writeFileSync\s*\}\s*from\s*['"]node:fs['"];?\s*\nwriteFileSync\(new URL\(['"]([\w./-]+)['"],\s*import\.meta\.url\),\s*("(?:[^"\\]|\\.)*")\);?$/,
  );
  if (!match) return undefined;
  try {
    return { file: match[1], added: JSON.parse(match[2]), removed: '' };
  } catch {
    return undefined;
  }
}

function sourceRead(event, script) {
  if (!reads(event, script)) return false;
  if (event.call?.name === 'Read')
    return event.call.args?.offset == null && event.call.args?.limit == null;
  // Mixed historical output is limited to one cat plus filesystem listings.
  const segments = commandOf(event)
    .split(';')
    .map((part) => part.trim());
  const cats = segments.filter((part) => /^cat\s/.test(part));
  if (cats.length !== 1) return false;
  const files = cats[0]
    .replace(/\s+2>\/dev\/null$/, '')
    .split(/\s+/)
    .slice(1);
  if (
    !files.length ||
    files.some(
      (file) =>
        !/^[\w./-]+$/.test(file) || (!samePath(file, script, event) && !file.endsWith('.json')),
    )
  )
    return false;
  return segments.every(
    (part) =>
      part === cats[0] ||
      /^(?:ls -la|echo ---|find (?:[\w./-]+ )+(?:-path \.\/\.git -prune -o )?-type f(?: -print)? \| head -\d+)$/.test(
        part,
      ),
  );
}

export function writeEvidence(events) {
  return events.map((event, index) => {
    if (!['Bash', 'exec_command'].includes(event.call?.name?.split('.').at(-1))) return event;
    const heredoc = heredocChange(event);
    if (heredoc?.uncertain)
      return { ...event, uncertainWrite: true, uncertainFiles: [heredoc.file] };
    const cmd = commandOf(event).trim();
    if (!invokesGenerator(cmd)) return event;
    // The supported script has no branches; an optional post-read must match its literal body.
    const invocation = cmd.match(
      /^node\s+([\w./-]+)(?:\s*&&\s*cat\s+([\w./-]+))?(?:\s*&&\s*git status --short)?\s*$/,
    );
    const cwd = event.call.args.workdir || event.call.args.cwd || event.raw.cwd || event.workspace;
    const script = invocation && (cwd ? path.resolve(cwd, invocation[1]) : invocation[1]);
    const prior = events.slice(0, index);
    const source =
      invocation &&
      prior.findLast(
        (candidate) =>
          candidate.actor === event.actor &&
          candidate.success === true &&
          sourceRead(candidate, script),
      );
    const change = source && literalScript(visibleText(source));
    const stale =
      source &&
      prior
        .slice(prior.indexOf(source) + 1)
        .some(
          (candidate) =>
            candidate.call?.ref !== event.call?.ref &&
            (editedText(candidate, script) !== undefined || invokesGenerator(commandOf(candidate))),
        );
    if (change && !stale) {
      const file = cwd
        ? path.resolve(cwd, path.dirname(invocation[1]), change.file)
        : path.join(path.dirname(invocation[1]), change.file);
      const postRead = invocation[2] && (cwd ? path.resolve(cwd, invocation[2]) : invocation[2]);
      if (
        event.success === true &&
        (!postRead ||
          (samePath(file, postRead, event) &&
            visibleText(event)
              .replace(/^[ MARCUD?!]{2} [^\n]*(?:\n|$)/gm, '')
              .trimEnd() === change.added.trimEnd()))
      ) {
        return { ...event, provenChanges: [{ ...change, file }], writeBasis: positions(source) };
      }
    }
    // A failed invocation is not proof of a successful edit; unknown effects stay explicit.
    return { ...event, uncertainWrite: true };
  });
}
