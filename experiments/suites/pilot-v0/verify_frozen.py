#!/usr/bin/env python3
"""检查 pilot-v0 的冻结题库、批次顺序和可重建起点。"""

import argparse
import csv
import hashlib
import json
import os
import subprocess
import tempfile
from pathlib import Path


SUITE = Path(__file__).resolve().parent
SUITE_DOCUMENTS = ('README.md', 'rubric.md', 'calibration.md', 'verify_frozen.py')
GIT_ENV = {**os.environ, 'GIT_CONFIG_GLOBAL': os.devnull, 'GIT_CONFIG_NOSYSTEM': '1', 'GIT_CONFIG_COUNT': '0'}


def sha256(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def file_records(root):
    records = {}
    for current, directories, files in os.walk(root):
        if '.git' in directories:
            directories.remove('.git')
        folder = Path(current)
        for name in list(directories):
            if (folder / name).is_symlink():
                files.append(name)
                directories.remove(name)
        for name in files:
            path = folder / name
            relative = path.relative_to(root).as_posix()
            if path.is_symlink():
                records[relative] = ['symlink', os.readlink(path)]
            else:
                mode = 'executable' if path.stat().st_mode & 0o111 else 'file'
                records[relative] = [mode, sha256(path)]
    return records


def suite_assets():
    assets = {f'cases/{name}': value for name, value in file_records(SUITE / 'cases').items()}
    assets.update({name: ['file', sha256(SUITE / name)] for name in SUITE_DOCUMENTS})
    return assets


def git(workspace, *arguments):
    return subprocess.check_output(['git', '-C', str(workspace), *arguments], env=GIT_ENV).strip()


def snapshot(workspace, kind):
    files = file_records(workspace)
    payload = json.dumps(files, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    result = {'files': len(files), 'sha256': hashlib.sha256(payload.encode('utf-8')).hexdigest()}
    if (workspace / '.git').is_dir():
        result['head'] = git(workspace, 'rev-parse', 'HEAD').decode('ascii')
        if kind == 'review':
            result['base'] = git(workspace, 'rev-parse', 'HEAD^').decode('ascii')
            changes = git(workspace, 'diff', '--binary', '--no-ext-diff', 'HEAD^', 'HEAD')
            result['reviewDiffSha256'] = hashlib.sha256(changes).hexdigest()
    return result


def rebuild(case_id, archives, destination):
    case_dir = SUITE / 'cases' / case_id
    case = json.loads((case_dir / 'case.json').read_text(encoding='utf-8'))
    archive = archives / f'{case["upstream"]}.tar.gz'
    require(sha256(archive) == case['archiveSha256'], f'{case_id} 上游归档摘要不符')
    substitutions = {'archive': str(archive), 'workspace': str(destination)}
    command = [part.format_map(substitutions) for part in case['prepare']]
    subprocess.run(command, cwd=case_dir, env=GIT_ENV, check=True, stdout=subprocess.DEVNULL)
    lock = case['dependencies']
    require(sha256(destination / lock['lockfile']) == lock['lockfileSha256'], f'{case_id} 依赖锁摘要不符')
    if 'testLockfile' in lock:
        require(sha256(case_dir / lock['testLockfile']) == lock['testLockfileSha256'], f'{case_id} 测试依赖锁摘要不符')
    return snapshot(destination, case['kind'])


def verify_order(plan_path, manifest_path, case_ids):
    plan = json.loads(plan_path.read_text(encoding='utf-8'))
    order = plan_path.parent / plan['orderFile']
    require(sha256(manifest_path) == plan['suiteSha256'], '计划使用了不同的题库版本')
    require(sha256(plan_path.parent / 'plan.md') == plan['planSha256'], '批次计划正文摘要不符')
    require(sha256(order) == plan['orderSha256'], '批次顺序摘要不符')
    with order.open(newline='', encoding='utf-8') as stream:
        rows = list(csv.DictReader(stream))
    require(len(rows) == 42, '顺序必须包含 42 次会话')
    require([int(row['sequence']) for row in rows] == list(range(1, 43)), '运行顺序编号不连续')
    require(len({row['attempt'] for row in rows}) == 42, '尝试编号重复')
    require(len({row['pair'] for row in rows}) == 21, '配对编号重复')
    pairs = set()
    for first, second in zip(rows[::2], rows[1::2]):
        identity = (first['case'], int(first['repeat']))
        require(identity == (second['case'], int(second['repeat'])), '相邻的 A/B 会话应为同题同轮')
        require(first['pair'] == second['pair'] and {first['group'], second['group']} == {'A', 'B'}, '配对分组不符')
        pairs.add(identity)
    expected = {(case_id, repeat) for case_id in case_ids for repeat in (1, 2, 3)}
    require(pairs == expected, '配对必须覆盖七题各三轮')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archives', type=Path, help='本机上游归档目录。省略时检查冻结文件')
    parser.add_argument('--plan', type=Path, help='要核对的批次 plan.json')
    args = parser.parse_args()
    manifest_path = SUITE / 'frozen.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    require(suite_assets() == manifest['assets'], '题库文件或权限有变动')
    print('题面、评分规则、脚本和锁定文件摘要一致。')
    if args.plan:
        verify_order(args.plan.resolve(), manifest_path, manifest['snapshots'])
        print('已核对 21 对、42 次冻结会话顺序。')
    if args.archives:
        with tempfile.TemporaryDirectory(prefix='praxis-verify-frozen-') as folder:
            for case_id, expected in manifest['snapshots'].items():
                actual = rebuild(case_id, args.archives.resolve(), Path(folder) / case_id)
                require(actual == expected, f'{case_id} 重建起点与冻结摘要不符')
                print(f'{case_id} 重建摘要一致。', flush=True)


if __name__ == '__main__':
    main()
