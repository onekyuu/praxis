import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The bundled documents use ATX headings and inline Markdown links.
function proseOutsideFences(markdown: string): string {
  const lines: string[] = [];
  let fence = '';
  for (const line of markdown.split('\n')) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker?.[1].startsWith(fence) && !marker[2].trim()) fence = '';
    } else if (marker) {
      fence = marker[1];
    } else {
      lines.push(line);
    }
  }
  return lines.join('\n');
}

export function localLinks(prose: string): string[] {
  return [...prose.matchAll(/\]\(\s*(?:<([^>]+)>|([^\s)]+))/g)]
    .map(([, bracketed, plain]) => bracketed ?? plain)
    .filter((link) => !/^(?:https?:|mailto:)/i.test(link));
}

function headingIds(prose: string): Set<string> {
  const ids = new Set<string>();
  for (const [, heading] of prose.matchAll(/^ {0,3}#{1,6}[ \t]+(.+)$/gm)) {
    const base = heading
      .trim()
      .replace(/\s+#+$/, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '')
      .replaceAll(' ', '-');
    let id = base;
    for (let suffix = 1; ids.has(id); suffix++) id = `${base}-${suffix}`;
    ids.add(id);
  }
  return ids;
}

export async function assertDocumentLinks(documents: string[]) {
  const links = new Map<string, string[]>();
  const headings = new Map<string, Set<string>>();
  for (const document of documents) {
    const prose = proseOutsideFences(await readFile(document, 'utf8'));
    links.set(document, localLinks(prose));
    headings.set(document, headingIds(prose));
  }

  for (const [document, references] of links) {
    for (const link of references) {
      const url = new URL(link, pathToFileURL(document));
      const target = headings.get(fileURLToPath(url));
      assert.ok(target, `${document}: ${link}`);
      if (url.hash) {
        assert.ok(target.has(decodeURIComponent(url.hash.slice(1))), `${document}: ${link}`);
      }
    }
  }
}
