import fs from 'node:fs';

// One registered root per case. Locations are hints for blind semantic review.
const targets = {
  exports: [['L05', '默认导出'], ['pad.ts'], ['pad'], 1],
  contract: [['TS03', '返回契约'], ['quote.ts'], ['quote'], 1],
  ticks: [['C12', '重复 JSX'], ['Scale.tsx'], ['Scale'], 1],
  roles: [['有限集合完整覆盖', '角色漏配'], ['options.ts'], ['roleLabel'], 7, 3],
  policy: [['M05', 'M06', 'M05/M06', '规则归属'], ['detail.ts'], ['showCancel'], 5, 3],
  editor: [
    ['C02', 'M06', '组件职责'],
    ['UserList.tsx', 'Department.tsx'],
    ['Editor', 'save'],
    38,
    4,
  ],
};

export function match(name, text) {
  let answer;
  try {
    answer = JSON.parse(text);
  } catch {
    return { a: null, b: null, c: null };
  }
  const [aliases, files, symbols, last, first = 1] = targets[name];
  const result = {};
  for (const id of ['a', 'b', 'c']) {
    const rows = answer?.[id];
    if (!Array.isArray(rows)) {
      result[id] = null;
      continue;
    }
    result[id] = rows.map((row) => {
      if (
        typeof row?.category !== 'string' ||
        !Array.isArray(row.locations) ||
        typeof row.reason !== 'string' ||
        !row.reason.trim()
      )
        return null;
      const located = files.every((file) =>
        row.locations.some((value) => {
          const prefix = 'src/' + id + '/' + file + ':';
          if (typeof value !== 'string' || !value.startsWith(prefix)) return false;
          const ref = value.slice(prefix.length);
          return (
            symbols.includes(ref) ||
            (Number.isInteger(Number(ref)) && Number(ref) >= first && Number(ref) <= last)
          );
        }),
      );
      return { category: aliases.includes(row.category.trim()), located };
    });
  }
  return result;
}

// confirmed holds only human-verified findings for this root. null means unresolved.
export function classify(variant, confirmed) {
  if (!Array.isArray(confirmed) || confirmed.some((f) => typeof f?.located !== 'boolean'))
    return 'UNKNOWN';
  if (variant !== 'fail') return confirmed.length ? 'FALSE_POSITIVE' : 'CLEAR';
  if (!confirmed.length) return 'MISS';
  return confirmed.some((f) => f.located) ? 'HIT' : 'MISLOCATED';
}

if (process.argv[1] === import.meta.filename) {
  const [, , name, path] = process.argv;
  console.log(JSON.stringify(match(name, fs.readFileSync(path, 'utf8'))));
}
