import { isAbsolute, posix } from 'node:path';

// 适配器提交相对工作区的路径。"." 只用于表示整个授权目录。
export function validPath(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.length > 0 &&
    !path.includes('\0') &&
    !isAbsolute(path) &&
    path !== '..' &&
    !path.startsWith('../') &&
    posix.normalize(path) === path
  );
}
export function within(path: unknown, scopes: readonly string[]) {
  return (
    validPath(path) &&
    scopes.some((scope) => scope === '.' || scope === path || path.startsWith(scope + '/'))
  );
}
