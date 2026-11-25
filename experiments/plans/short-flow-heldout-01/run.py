"""Run the paired first-delivery study with a local public upstream clone."""

import argparse
import importlib
import json
import os
from pathlib import Path
import shutil
import subprocess as sp
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUT = ROOT / "experiments/runs" / HERE.name
sys.path.insert(0, str(ROOT / "experiments/suites/pilot-v0"))
sys.dont_write_bytecode = True
pilot = importlib.import_module("run")

PLAN = json.loads((HERE / "plan.json").read_text())
CODEX = shutil.which("codex")
PATH = "/opt/homebrew/opt/python@3.11/libexec/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
PYTHON = shutil.which(PLAN["python"], path=PATH)
PROBE = (HERE / "accept.py").read_text()
GIT_ENV = {
    **os.environ,
    "GIT_CONFIG_GLOBAL": os.devnull,
    "GIT_CONFIG_NOSYSTEM": "1",
    "GIT_CONFIG_COUNT": "0",
    "GIT_OPTIONAL_LOCKS": "0",
}


def dump(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")


def git(project, *args):
    return sp.check_output(
        ["git", "-C", project, "-c", "core.hooksPath=/dev/null", *args], env=GIT_ENV
    )


def export(repo, ref, dest):
    dest.mkdir(parents=True)
    sp.run(["tar", "-xf", "-", "-C", dest], input=git(repo, "archive", ref), check=True)


def prepare(repo, private):
    OUT.mkdir(parents=True, exist_ok=True)
    for group in "AB":
        pkg = private / group / "package"
        pkg.mkdir(parents=True)
        shutil.copytree(
            ROOT / "content",
            pkg / "content",
            ignore=shutil.ignore_patterns(".DS_Store"),
        )
        shutil.copy(ROOT / "package.json", pkg)
        if group == "A":
            sp.run(
                [
                    "patch",
                    "--batch",
                    "-s",
                    "-p1",
                    "-i",
                    HERE / "restore-baseline.patch",
                ],
                cwd=pkg,
                check=True,
            )
        js = """import {generateCodexPlugin} from './dist/hosts/codex.js';
import {selectResources} from './dist/catalog.js';
await generateCodexPlugin(selectResources({client:'codex'}).value.resources,process.argv[1],process.argv[2]);"""
        sp.run(
            ["node", "--input-type=module", "-e", js, private / group / "market", pkg],
            cwd=ROOT,
            check=True,
        )
    hashes = {}
    for group in "AB":
        base = private / group / "market/plugins/praxis"
        hashes[group] = {
            str(p.relative_to(base)): pilot.digest(p)
            for p in sorted(base.rglob("*"))
            if p.is_file()
        }
        shutil.copytree(base, OUT / ("plugin-" + group), dirs_exist_ok=True)
    assert set(hashes["A"]) == set(hashes["B"])
    assert {k for k, v in hashes["A"].items() if hashes["B"][k] != v} == {
        "skills/develop/SKILL.md",
        "references/workflows/develop.md",
    }
    dump(
        OUT / "freeze.json",
        {
            "documents": hashes,
            "plan": pilot.digest(HERE / "plan.json"),
            "grader": pilot.digest(HERE / "accept.py"),
            "codex": sp.check_output([CODEX, "--version"], text=True).strip(),
            "python": sp.check_output([PYTHON, "--version"], text=True).strip(),
        },
    )
    for key, case in PLAN["cases"].items():
        base = private / "starting" / key
        export(repo, case["base"], base)
        git(base, "init", "-q")
        git(base, "add", ".")
        git(
            base,
            "-c",
            "user.name=Fixture",
            "-c",
            "user.email=fixture@localhost",
            "commit",
            "-qm",
            "Project snapshot",
        )
        ref = private / "reference" / key
        export(repo, case["upstream"], ref)
        for label, project, expected in [
            ("base", base, False),
            ("upstream", ref, True),
        ]:
            env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1"}
            behavioral = sp.run(
                [PYTHON, "-", key],
                cwd=project,
                env=env,
                input=PROBE,
                text=True,
                capture_output=True,
                timeout=30,
            )
            suite = sp.run(
                [PYTHON, "-m", "unittest", "discover", "-s", "tests"],
                cwd=project,
                env=env,
                text=True,
                capture_output=True,
                timeout=120,
            )
            (OUT / f"calibrate-{key}-{label}.txt").write_text(
                behavioral.stdout + behavioral.stderr + suite.stdout + suite.stderr
            )
            assert (behavioral.returncode == 0) == expected and suite.returncode == 0, (
                key,
                label,
                suite.stderr[-1500:],
            )
    print(
        "preflight: both plugin manifests and six project calibrations verified",
        flush=True,
    )


def isolated(entry, private, suffix):
    attempt = private / "sessions" / (entry["id"] + suffix)
    home = attempt / "user"
    home.mkdir(parents=True, mode=0o700)
    config = home / ".codex"
    config.mkdir(mode=0o700)
    project = attempt / "more-itertools"
    shutil.copytree(private / "starting" / entry["case"], project)
    market = home / "market"
    shutil.copytree(private / entry["condition"] / "market", market)
    plugin = config / "plugins/cache/praxis-local/praxis/0.4.1"
    shutil.copytree(market / "plugins/praxis", plugin)
    profile = (
        '[marketplaces.praxis-local]\nsource_type="local"\nsource='
        + json.dumps(str(market))
        + '\n[plugins."praxis@praxis-local"]\nenabled=true'
    )
    pilot.write_profile(config, profile, private, [], plugin, [], multi_agent=False)
    cfg = config / "config.toml"
    body = cfg.read_text().split("[permissions.pilot.network]")[0]
    cfg.write_text(body + "[permissions.pilot.network]\nenabled=false\n")
    tmp = attempt / "temporary"
    tmp.mkdir()
    env = {
        "PATH": PATH,
        "HOME": str(home),
        "CODEX_HOME": str(config),
        "TMPDIR": str(tmp),
        "TZ": "UTC",
        "GIT_OPTIONAL_LOCKS": "0",
        "GIT_CONFIG_GLOBAL": os.devnull,
        "GIT_CONFIG_NOSYSTEM": "1",
        "PYTHONDONTWRITEBYTECODE": "1",
    }
    return project, config, plugin, env


def check(project, env, args, stdin=None, timeout=90):
    return pilot.run(
        [CODEX, "sandbox", "-P", "pilot", "-C", str(project), "--", *args],
        project,
        env,
        timeout,
        stdin,
    )


def attempt(entry, private, suffix=""):
    project, config, plugin, env = isolated(entry, private, suffix)
    key = entry["case"]
    prompt = PLAN["cases"][key]["prompt"]
    out = OUT / (entry["id"] + suffix)
    out.mkdir()
    cmd = [
        CODEX,
        "exec",
        "--ignore-rules",
        "--json",
        "--disable",
        "shell_snapshot",
        "-C",
        str(project),
        "-m",
        PLAN["model"],
        "-c",
        'model_reasoning_effort="high"',
        "-",
    ]
    cat = pilot.run([CODEX, "debug", "prompt-input", prompt], project, env, 45)
    pilot.keep_output(out, "prompt-input", cat, project, private)
    assert cat[0] == 0 and (
        "praxis:develop" in cat[1] or str(plugin / "skills/develop") in cat[1]
    ), "develop missing in catalog"
    probe = check(
        project,
        env,
        [
            "/bin/sh",
            "-c",
            'test -r "$1" && test ! -r "$2" && test ! -r "$3" && test ! -r "$4" && touch .permission-probe && unlink .permission-probe && python3 --version',
            "sh",
            str(plugin / "skills/develop/SKILL.md"),
            str(HERE / "accept.py"),
            str(private / "reference" / key / "README.rst"),
            str(Path.home() / ".codex/auth.json"),
        ],
    )
    pilot.keep_output(out, "permissions", probe, project, private)
    assert probe[0] == 0, ("permissions", probe[2][-350:])
    cap = pilot.Capture(out, project, private)
    cap.save_json(
        "input.json",
        {
            "entry": entry,
            "cmd": cmd,
            "env": env,
            "permissions": (config / "config.toml").read_text(),
            "prompt": prompt,
        },
    )
    auth = config / "auth.json"
    try:
        # Ordinary local CLI login, inaccessible to the candidate's tool sandbox.
        auth.symlink_to(Path.home() / ".codex/auth.json")
        res = pilot.run_observed(cmd, project, env, PLAN["seconds"], prompt, cap)
    finally:
        auth.unlink(missing_ok=True)
    events = list(pilot.json_events(res[1].splitlines()))
    turn = next((e for e in reversed(events) if e.get("type") == "turn.completed"), {})
    usage = turn.get("usage") or {}
    contexts = []
    reroutes = []
    for path in (config / "sessions").rglob("rollout-*.jsonl"):
        for row in pilot.json_events(path.read_text().splitlines()):
            payload = row.get("payload") or {}
            if row.get("type") == "turn_context":
                contexts.append([payload.get("model"), payload.get("effort")])
            if row.get("type") == "event_msg" and payload.get("type") in (
                "model_reroute",
                "model_changed",
            ):
                reroutes.append(payload.get("type"))
    dump(out / "model.json", {"contexts": contexts, "reroutes": reroutes})
    shutil.rmtree(config / "sessions", ignore_errors=True)
    record = {
        **entry,
        "attempt": out.name,
        "seconds": res[3],
        "input": usage.get("input_tokens"),
        "cached": usage.get("cached_input_tokens"),
        "output": usage.get("output_tokens"),
    }
    complete = bool(turn and res[0] == 0 and res[4] == "completed")
    bodies = [
        e.get("item", {}).get("aggregated_output", "")
        for e in events
        if e.get("type") == "item.completed"
    ]
    for label, doc in [
        ("skill", "skills/develop/SKILL.md"),
        ("flow", "references/workflows/develop.md"),
    ]:
        lines = [
            line for line in (plugin / doc).read_text().splitlines() if len(line) > 35
        ]
        record[label] = any(line in body for line in lines for body in bodies)
    model_verified = bool(contexts) and not reroutes and all(
        c == [PLAN["model"], PLAN["effort"]] for c in contexts
    )
    if not complete or not model_verified:
        record["status"] = "incomplete" if not complete else "model-unverified"
        dump(out / "result.json", record)
        print(json.dumps(record), flush=True)
        # Keep budget timeouts in the sample and advance to the next scheduled run.
        return res[4] == "timeout" and model_verified
    git(project, "add", "--intent-to-add", "--all")
    diff = git(project, "diff", "--binary", "HEAD")
    (out / "submission.diff").write_bytes(diff)
    files = git(project, "diff", "--name-only", "HEAD").decode().splitlines()
    record["files"] = ";".join(files)
    grade(project, env, private, record, out)
    record["status"] = "delivered"
    dump(out / "result.json", record)
    print(json.dumps(record), flush=True)
    return True


def grade(project, env, private, record, out):
    key = record["case"]
    # Each check executes candidate code under the same network-off workspace sandbox.
    original = private / "starting" / key
    replay = project.parent / "test-replay"
    shutil.copytree(original, replay)
    tests_delta = git(project, "diff", "--binary", "HEAD", "--", "tests")

    def outcome(label, workspace, args, stdin=None):
        r = check(workspace, env, args, stdin)
        pilot.keep_output(out, label, r, workspace, private)
        return r

    independent = outcome("public-contract", project, [PYTHON, "-", key], PROBE)
    record["behavior"] = "behavior passed" in independent[1]
    record["stub"] = independent[0] == 0
    run_suite = [PYTHON, "-m", "unittest", "discover", "-s", "tests"]
    record["candidate_suite"] = outcome("candidate-suite", project, run_suite)[0] == 0
    if tests_delta:
        sp.run(
            ["git", "apply", "--binary", "-"],
            cwd=replay,
            input=tests_delta,
            env=GIT_ENV,
            check=True,
        )
        replayed = outcome("regression-on-base", replay, run_suite)
        record["red"] = (
            replayed[0] != 0
            and replayed[4] == "completed"
            and ("FAILED (" in replayed[2])
        )
    else:
        record["red"] = False
    frozen = project.parent / "original-suite"
    shutil.copytree(project, frozen, ignore=shutil.ignore_patterns(".git"))
    shutil.rmtree(frozen / "tests")
    shutil.copytree(original / "tests", frozen / "tests")
    record["original_suite"] = outcome("original-suite", frozen, run_suite)[0] == 0


def regrade(entry, private, suffix=""):
    original = OUT / (entry["id"] + suffix)
    record = json.loads((original / "result.json").read_text())
    if record["status"] == "incomplete":
        print(f"{entry['id']}: no first delivery to replay", flush=True)
        return
    out = original / "verified"
    out.mkdir()
    project, _, _, env = isolated(entry, private, suffix + "-verify")
    sp.run(
        ["git", "apply", "--binary", "-"],
        cwd=project,
        env=GIT_ENV,
        input=(original / "submission.diff").read_bytes(),
        check=True,
    )
    git(project, "add", "--intent-to-add", "--all")
    assert (
        git(project, "diff", "--binary", "HEAD")
        == (original / "submission.diff").read_bytes()
    )
    grade(project, env, private, record, out)
    record["submission_sha256"] = pilot.digest(original / "submission.diff")
    dump(out / "result.json", record)
    print(json.dumps(record), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["prepare", "run", "regrade"])
    parser.add_argument("private", type=Path)
    parser.add_argument("--repo", type=Path)
    parser.add_argument("--from-index", type=int, default=0)
    parser.add_argument("--suffix", default="")
    parser.add_argument("--until", type=int)
    args = parser.parse_args()
    if args.action == "prepare":
        prepare(args.repo, args.private)
    else:
        for entry in PLAN["order"][args.from_index : args.until]:
            if args.action == "regrade":
                regrade(entry, args.private, args.suffix)
                continue
            if not attempt(entry, args.private, args.suffix):
                sys.exit(2)
