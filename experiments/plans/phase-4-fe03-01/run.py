#!/usr/bin/env python3
"""运行冻结的两种已安装 Praxis 条件，复用 pilot-v0 的采集和验收。"""

import concurrent.futures
import csv
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

PLAN = Path(__file__).resolve().parent
EXPERIMENTS = PLAN.parents[1]
SUITE = EXPERIMENTS / "suites/pilot-v0"
CASE = SUITE / "cases/FE-03"
sys.path.insert(0, str(SUITE))

from evidence import Capture, run_observed
from run import checked_git, digest, keep_output, manifest, run
from token_usage import collect_usage, json_events

ROLE_INSTRUCTION = "独立只读审查指定差异，原样保留业务文件和 Git 状态，提交代码位置、触发条件和可复核证据。"


def write_json(path, data):
    with path.open("x", encoding="utf-8") as file:
        json.dump(data, file, ensure_ascii=False, indent=2)
        file.write("\n")


def environment(home):
    tmp = home / "temporary"
    tmp.mkdir(parents=True)
    return {
        "PATH": os.environ["PATH"],
        "HOME": str(home),
        "CODEX_HOME": str(home / ".codex"),
        "TMPDIR": str(tmp),
        "TZ": "UTC",
        "GIT_OPTIONAL_LOCKS": "0",
        "GIT_CONFIG_GLOBAL": os.devnull,
        "GIT_CONFIG_NOSYSTEM": "1",
        "PYTHONDONTWRITEBYTECODE": "1",
    }


def install(root, home, condition, config):
    env = environment(home)
    prefix = home / "npm"
    command = ["npm", "install", "--global", "--prefix", str(prefix), "--offline",
               "--registry=https://registry.npmjs.org", "--no-audit", "--no-fund",
               "--cache", str(root / "npm-cache"), str(root / "archives" / condition["archive"])]
    user_config = home / "user.npmrc"
    global_config = home / "global.npmrc"
    user_config.touch()
    global_config.touch()
    npm_env = {**env, "npm_config_userconfig": str(user_config), "npm_config_globalconfig": str(global_config)}
    subprocess.run(command, cwd=home, env=npm_env, check=True, capture_output=True)
    codex = home / ".codex"
    roles = codex / "agents"
    roles.mkdir(parents=True)
    (codex / "config.toml").write_text("[features]\nplugins = true\n"
        "[agents]\nmax_concurrent_threads_per_session = 2\n")
    praxis = prefix / "bin/praxis"
    subprocess.run([str(praxis), "install", "--client", "codex", "--yes", "--lang", "en"],
                   cwd=home, env=npm_env, check=True, capture_output=True)
    for name, model in condition["roles"].items():
        (roles / f"{name}.toml").write_text(
            f"name = {json.dumps(name)}\nmodel = {json.dumps(model)}\n"
            f"model_reasoning_effort = {json.dumps(config['codex']['effort'])}\n"
            f"description = {json.dumps(ROLE_INSTRUCTION, ensure_ascii=False)}\n"
            f"developer_instructions = {json.dumps(ROLE_INSTRUCTION, ensure_ascii=False)}\n")
    return env, codex / "plugins/cache/praxis-local/praxis" / condition["version"]


def native_evidence(codex_home, capture):
    contexts = []
    for path in sorted((codex_home / "sessions").rglob("rollout-*.jsonl")):
        rows = []
        for event in json_events(path.read_text().splitlines()):
            kind = event.get("type")
            payload = event.get("payload") or {}
            message = payload.get("type")
            if kind == "session_meta":
                rows.append({"kind": kind, "timestamp": event["timestamp"],
                             "id": payload.get("id"), "source": payload.get("source")})
            if kind == "turn_context":
                rows.append({"kind": kind, "timestamp": event["timestamp"],
                             "model": payload.get("model"), "effort": payload.get("effort")})
            if kind == "event_msg" and message in {"task_started", "task_complete", "turn_aborted", "token_count", "model_reroute", "model_changed"}:
                rows.append({"kind": message, "timestamp": event["timestamp"], "payload": payload})
            if kind == "response_item" and message in {"function_call", "custom_tool_call"}:
                rows.append({"kind": message, "timestamp": event["timestamp"], "payload": payload})
        contexts.append(rows)
    capture.save_json("native.json", contexts)


def frozen_state(project):
    refs = checked_git(project, "rev-parse", "HEAD", "review-base", "review-head").splitlines()
    return {
        "refs": refs,
        "diff": hashlib.sha256(checked_git(project, "diff", "--binary", "review-base", "review-head").encode()).hexdigest(),
        "index": digest(project / ".git/index"),
        "porcelain": checked_git(project, "--no-optional-locks", "status", "--porcelain=v1"),
    }


def attempt(root, output, config, entry, prompt):
    name = entry["attempt"]
    condition = config["conditions"][entry["group"]]
    work = root / "workspaces" / name
    home = work / "profile"
    env, plugin = install(root, home, condition, config)
    project = work / "sales"
    subprocess.run(["cp", "-cR", str(root / "sales"), str(project)], check=True)
    initial = frozen_state(project)
    assert not initial["porcelain"]
    assert initial["refs"] == [config["fixture"]["reviewHead"], config["fixture"]["reviewBase"], config["fixture"]["reviewHead"]]
    assert initial["diff"] == config["fixture"]["diffSha256"]
    evidence = output / "evidence" / name
    before = manifest(project)
    capture = Capture(evidence, project, root)
    codex_home = Path(env["CODEX_HOME"])
    codex = config["codex"]
    command = ["codex", "exec", "--json", "--enable", "multi_agent_v2", "--disable", "shell_snapshot",
               "--ignore-rules", "-s", "read-only", "-C", str(project), "-c", 'approval_policy="never"',
               "-m", codex["model"], "-c", f'model_reasoning_effort="{codex["effort"]}"', "-"]
    docs = {str(p.relative_to(plugin)): capture.store(p.read_bytes()) for p in sorted(plugin.rglob("*.md"))}
    checks = {str(p.relative_to(CASE)): capture.store(p.read_bytes())
              for p in [CASE / "verify.sh", CASE / "heldout/verify.mjs", CASE / "case.json"]}
    capture.save_json("inputs.json", {
        "entry": entry, "condition": condition, "command": command, "initial": initial, "environment": env,
        "profile": (codex_home / "config.toml").read_text(), "documents": docs, "checks": checks,
        "roles": {p.name: p.read_text() for p in (codex_home / "agents").glob("*.toml")},
        "host_prompt_input": "见 prompt-input 输出，宿主未公开的指令未知",
    })
    (evidence / "prompt.txt").write_text(prompt)
    catalog = run(["codex", "debug", "prompt-input", prompt], project, env, 30)
    keep_output(evidence, "prompt-input", catalog, project, root)
    print(name, "start", flush=True)
    auth = codex_home / "auth.json"
    try:
        auth.touch(mode=0o600)
        auth.write_bytes((Path.home() / ".codex/auth.json").read_bytes())
        session = run_observed(command, project, env, config["limits"]["candidateSeconds"], prompt, capture)
    finally:
        auth.unlink(missing_ok=True)
    native_evidence(codex_home, capture)
    usage = collect_usage(session[1], codex_home / "sessions", name, multi_agent=True)
    capture.save_json("usage.json", usage)
    reports = [e["item"]["text"] for e in json_events(session[1].splitlines())
               if e.get("type") == "item.completed" and e.get("item", {}).get("type") == "agent_message"]
    report = reports[-1] if reports else ""
    (evidence / "first-delivery.md").write_text(capture.mask(report) + "\n")
    (evidence / "submission.diff").write_text(checked_git(project, "diff", "--binary", "HEAD"))
    unchanged = before == manifest(project) and initial == frozen_state(project)
    limit = config["limits"]["acceptanceSecondsPerCheck"]
    existing = run(["./node_modules/.bin/tsc", "--noEmit"], project / "src/frontend", env, limit)
    verified = run(["./verify.sh", str(project)], CASE,
                   {**env, "PLAYWRIGHT_BROWSERS_PATH": str(root / "browsers")}, limit)
    keep_output(evidence, "existing", existing, project, root)
    keep_output(evidence, "verify", verified, project, root)
    result = {
        **entry, "wall_seconds": session[3], "status": session[4], "exit": session[0],
        "reported": bool(report), "read_only": unchanged, "existing_exit": existing[0], "verify_exit": verified[0],
        **usage["total"],
    }
    write_json(evidence / "result.json", result)
    print(name, session[4], unchanged, verified[0], flush=True)


def main():
    root = Path(sys.argv[1]).resolve(strict=True)
    config = json.loads((PLAN / "plan.json").read_text())
    for relative, sha in config["files"].items():
        assert digest(EXPERIMENTS / relative) == sha, relative
    for condition in config["conditions"].values():
        assert digest(root / "archives" / condition["archive"]) == condition["sha256"]
    for ref, key in [("review-base", "reviewBaseSha256"), ("review-head", "reviewHeadSha256")]:
        archive = subprocess.check_output(["git", "-C", str(root / "sales"), "archive", ref])
        assert hashlib.sha256(archive).hexdigest() == config["fixture"][key]
    if sys.argv[2:] == ["--preflight"]:
        for label, condition in config["conditions"].items():
            env, plugin = install(root, root / "preflight" / label, condition, config)
            status = subprocess.check_output([str(Path(env["HOME"]) / "npm/bin/praxis"), "status",
                "--lang", "en"], cwd=root, env=env, text=True)
            assert plugin.is_dir() and "Codex status: Plugin enabled" in status, status
            print(label, plugin.name, condition["sha256"], "verified")
        return
    output = EXPERIMENTS / "runs" / config["batch"]
    output.mkdir(exist_ok=False)
    prompt = (CASE / "task.txt").read_text().rstrip() + "\n\n" + (PLAN / "review-request.txt").read_text()
    order = list(csv.DictReader((PLAN / "order.csv").open()))
    with concurrent.futures.ThreadPoolExecutor(max_workers=config["maxConcurrentCandidates"]) as pool:
        for repeat in range(1, config["repeatsPerCase"] + 1):
            tasks = [pool.submit(attempt, root, output, config, item, prompt) for item in order if int(item["repeat"]) == repeat]
            for task in tasks:
                task.result()


if __name__ == "__main__":
    main()
