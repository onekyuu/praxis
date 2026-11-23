#!/usr/bin/env python3
"""运行 pilot-v0 的冻结配对批次并保留首次交付。"""

import argparse
import csv
import hashlib
import io
import json
import os
import re
import shutil
import signal
import subprocess
import time
from pathlib import Path

from verify_frozen import SUITE, suite_assets, verify_order
from evidence import Capture, read_evidence, redact, run_observed
from token_usage import collect_usage, json_events


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(command, cwd, env, timeout, input_text=None):
    start = time.monotonic()
    process = subprocess.Popen(
        command,
        cwd=cwd,
        env=env,
        stdin=subprocess.PIPE if input_text is not None else subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        errors="replace",
        start_new_session=True,
    )
    status = "completed"
    try:
        stdout, stderr = process.communicate(input_text, timeout=timeout)
    except subprocess.TimeoutExpired:
        status = "timeout"
        os.killpg(process.pid, signal.SIGKILL)
        stdout, stderr = process.communicate()
    except BaseException:
        os.killpg(process.pid, signal.SIGKILL)
        process.wait()
        raise
    return process.returncode, stdout, stderr, round(time.monotonic() - start, 3), status


def keep_output(directory, label, result, workspace, private_root):
    code, stdout, stderr, seconds, status = result
    home = str(Path.home())
    replacements = (
        (str(workspace), "<工作区>"),
        (str(private_root), "<临时批次目录>"),
        (home, "<用户目录>"),
    )
    for suffix, text in (("stdout", stdout), ("stderr", stderr)):
        for source, masked in replacements:
            text = text.replace(source, masked)
        text = redact(text)
        (directory / f"{label}.{suffix}").write_text(text, encoding="utf-8")
    (directory / f"{label}.json").write_text(
        json.dumps({"exit_code": code, "seconds": seconds, "status": status}, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )


def checked_git(workspace, *args):
    return subprocess.check_output(
        ["git", "-C", str(workspace), *args],
        env={**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_COUNT": "0"},
        text=True,
    )


def manifest(workspace):
    files = checked_git(workspace, "ls-files", "--cached", "--others", "--exclude-standard", "-z").split("\0")
    result = {}
    for name in sorted(set(files) - {""}):
        path = workspace / name
        if path.is_symlink():
            result[name] = f"link:{os.readlink(path)}"
        elif path.is_file():
            result[name] = digest(path)
    return result


def response_metrics(events, plugin_root):
    usage = None
    read_paths = set()
    for event in json_events(events.splitlines()):
        if event.get("type") == "turn.completed":
            usage = event.get("usage") or {}
    read_paths.update(record["path"] for record in read_evidence(events, plugin_root)
                      if record["content_status"] != "unconfirmed")
    return usage, sorted(read_paths)


def config_value(value):
    return json.dumps(str(value), ensure_ascii=False)


def write_profile(home, group_config, private_root, roots, plugin_root, readonly_workspace_paths, *, multi_agent=False):
    filesystem = {
        ":minimal": "read",
        ":tmpdir": "write",
        "/private/tmp": "deny",
        str(private_root): "deny",
        str(Path.home()): "deny",
        str(Path(__file__).resolve().parents[3]): "deny",
        "/opt/homebrew": "read",
        "/System/Library/OpenSSL": "read",
        "/private/etc/hosts": "read",
    }
    for root in roots:
        filesystem[str(root)] = "read"
    if plugin_root:
        filesystem[str(plugin_root)] = "read"
    config = ['default_permissions = "pilot"', 'approval_policy = "never"', 'web_search = "disabled"', group_config]
    config += [
        "[features]",
        "plugins = true",
        "network_proxy = true",
        "multi_agent = false",
        f"multi_agent_v2 = {json.dumps(multi_agent)}",
        "hooks = false",
        "apps = false",
        "memories = false",
        "[permissions.pilot.filesystem]",
        *(f"{config_value(path)} = {config_value(mode)}" for path, mode in filesystem.items()),
        '[permissions.pilot.filesystem.":workspace_roots"]',
        '"." = "write"',
        '".git" = "read"',
        '".agents" = "read"',
        '".codex" = "read"',
        '"node_modules" = "read"',
        *(f'{config_value(path)} = "read"' for path in readonly_workspace_paths),
        "[permissions.pilot.network]",
        "enabled = true",
        "allow_local_binding = true",
        "[permissions.pilot.network.domains]",
        '"127.0.0.1" = "allow"',
        '"localhost" = "allow"',
    ]
    (home / "config.toml").write_text("\n".join(config) + "\n", encoding="utf-8")


def configured_command(command, workspace):
    return [value.replace("{workspace}", str(workspace)) for value in command]


def prepare_attempt(case, group, private_root, attempt_root, *, multi_agent=False, plugin_version="0.1.0"):
    attempt_root.mkdir(parents=True)
    source = Path(case["prepared"])
    workspace = attempt_root / "project"
    subprocess.run(["cp", "-cR", str(source), str(workspace)], check=True)
    before = manifest(workspace)
    if before != case["files"]:
        raise RuntimeError("工作目录起点与冻结校验值不符")

    profile_home = private_root / "profiles" / group / "home" / ".codex"
    plugin_root = profile_home / "plugins/cache/praxis-local/praxis" / plugin_version if group == "B" else None
    config_home = attempt_root / ".codex"
    config_home.mkdir(mode=0o700)
    if group == "B":
        (config_home / "plugins").symlink_to(profile_home / "plugins", target_is_directory=True)
    write_profile(
        config_home,
        (profile_home / "config.toml").read_text(encoding="utf-8"),
        private_root,
        case.get("read_roots", []),
        plugin_root,
        case.get("readonly_workspace_paths", []),
        multi_agent=multi_agent,
    )
    temporary = attempt_root / "tmp"
    temporary.mkdir()
    env = {
        "PATH": case["path"],
        "HOME": str(attempt_root),
        "CODEX_HOME": str(config_home),
        "TMPDIR": str(temporary),
        "TZ": "UTC",
        "PYTHONDONTWRITEBYTECODE": "1",
        "GIT_OPTIONAL_LOCKS": "0",
        "GIT_CONFIG_GLOBAL": os.devnull,
        "GIT_CONFIG_NOSYSTEM": "1",
        **case.get("env", {}),
    }
    return workspace, config_home, env, before, plugin_root


def sandbox_command(codex, workspace, command):
    return [codex, "sandbox", "-P", "pilot", "-C", str(workspace), "--", *command]


def attempt(plan, entry, private_root, output):
    case = plan["cases"][entry["case"]]
    case_directory = SUITE / "cases" / entry["case"]
    evidence = output / "evidence" / entry["id"]
    evidence.mkdir(parents=True)
    attempt_root = private_root / "attempts" / entry["id"]
    multi_agent = plan.get("multi_agent", False)
    workspace, config_home, env, before, plugin_root = prepare_attempt(
        case, entry["group"], private_root, attempt_root,
        multi_agent=multi_agent, plugin_version=plan.get("plugin_version", "0.1.0"),
    )
    prompt = (case_directory / "task.txt").read_text(encoding="utf-8")
    if digest(case_directory / "task.txt") != case["prompt_sha256"]:
        raise RuntimeError(f"{entry['case']} 题面与冻结校验值不符")
    (evidence / "prompt.txt").write_text(prompt, encoding="utf-8")
    persistence = [] if multi_agent else ["--ephemeral"]
    command = [plan["codex"], "exec", *persistence, "--ignore-rules", "--json", "-C", str(workspace),
               "-m", plan["model"], "-c", f'model_reasoning_effort="{plan["effort"]}"', "-"]
    capture = Capture(evidence, workspace, private_root)
    documents = {}
    for path in sorted(workspace.glob("*.md")):
        if path.is_file() and not path.is_symlink():
            documents[str(path.relative_to(workspace))] = capture.store(path.read_bytes())
    plugin_documents = {}
    if entry["group"] == "B":
        plugin_documents = {str(path.relative_to(plugin_root)): capture.store(path.read_bytes()) for path in sorted(plugin_root.rglob("*.md"))}
    capture.save_json("inputs.json", {"entry": entry, "command": command, "candidate_seconds": plan["timeout_seconds"],
                      "acceptance_seconds": plan["acceptance_seconds"], "profile": (config_home / "config.toml").read_text(),
                      "project_documents": documents, "plugin_documents": plugin_documents,
                      "environment": env, "case": case, "runner_sha256": digest(Path(__file__)),
                      "collector_sha256": digest(Path(__file__).with_name("evidence.py")),
                      "usage_collector_sha256": digest(Path(__file__).with_name("token_usage.py")),
                      "instruction_coverage": "exported prompt-input and supplied files; unexported host instructions remain unknown"})
    evaluation_files = [SUITE / "rubric.md", SUITE / "frozen.json", case_directory / "case.json"]
    evaluation_files.extend(path for path in case_directory.iterdir() if path.is_file() and path.suffix in (".py", ".sh"))
    capture.save_json("evaluation-inputs.json", {"files": {str(path.relative_to(SUITE)): capture.store(path.read_bytes()) for path in evaluation_files},
                      "successful_assertion_values": "not individually printed by frozen graders; preserve test source and per-test outcomes; do not infer unprinted values"})
    catalog = run([plan["codex"], "debug", "prompt-input", prompt], workspace, env, 30)
    keep_output(evidence, "prompt-input", catalog, workspace, private_root)

    auth = config_home / "auth.json"
    try:
        auth.touch(mode=0o600)
        auth.write_bytes((Path.home() / ".codex/auth.json").read_bytes())
        result = run_observed(command, workspace, env, plan["timeout_seconds"], prompt, capture)
    finally:
        auth.unlink(missing_ok=True)

    keep_output(evidence, "events", result, workspace, private_root)
    capture.save_json("reads.json", read_evidence(result[1], plugin_root if entry["group"] == "B" else None))
    after = manifest(workspace)
    changed = sorted(name for name in before.keys() | after.keys() if before.get(name) != after.get(name))
    (evidence / "files.json").write_text(json.dumps(changed, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    checked_git(workspace, "-c", "core.hooksPath=/dev/null", "add", "--intent-to-add", "--all")
    (evidence / "submission.diff").write_text(
        checked_git(workspace, "diff", "--binary", "--no-ext-diff", "--no-textconv", "HEAD"), encoding="utf-8"
    )

    turn_usage, reads = response_metrics(result[1], plugin_root)
    usage = collect_usage(result[1], config_home / "sessions", entry["id"], multi_agent=multi_agent)
    capture.save_json("usage.json", usage)
    checks = {}
    if result[4] == "completed" and result[0] == 0 and turn_usage is not None:
        labels = ("existing", "verify_build", "verify") if case.get("verify_build") else ("existing", "verify")
        for label in labels:
            if label == "verify" and checks.get("verify_build") is False:
                break
            command = configured_command(case[label], workspace)
            run_env = env
            if label == "verify":
                run_env = {**env, **case.get("verify_env", {})}
            else:
                command = sandbox_command(plan["codex"], workspace, command)
            verified = run(command, workspace if label != "verify" else case_directory, run_env, plan["acceptance_seconds"])
            keep_output(evidence, label, verified, workspace, private_root)
            capture.save_json(f"{label}-invocation.json", {"command": command, "cwd": str(workspace if label != "verify" else case_directory),
                              "environment_overrides": case.get("verify_env", {}) if label == "verify" else {},
                              "submission_sha256": digest(evidence / "submission.diff"), "state_id": capture.state_id})
            checks[label] = verified[0] == 0 and verified[4] == "completed"
    row = {
        **entry,
        "status": result[4] if result[4] == "timeout" else ("completed" if result[0] == 0 and turn_usage is not None else "error"),
        "wall_seconds": result[3],
        "behavior_pass": checks.get("existing", False) and checks.get("verify", False) and (case["kind"] != "review" or not changed),
        **usage["total"],
        "matching": "observed" if any(path.startswith("skills/") for path in reads) else ("unobserved" if turn_usage is not None else "unknown"),
        "praxis_reads": ";".join(reads),
        "quality": "pending",
        "evidence": str(evidence.relative_to(output)),
    }
    (evidence / "result.json").write_text(json.dumps(row, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, required=True, help="本机冻结批次配置")
    parser.add_argument("--plan", type=Path, required=True, help="冻结批次 plan.json")
    parser.add_argument("--case", help="仅运行该题，保留冻结顺序")
    parser.add_argument("--output", type=Path, required=True, help="版本化批次证据目录")
    options = parser.parse_args()
    plan = json.loads(options.config.read_text(encoding="utf-8"))
    output = options.output.resolve(strict=True)
    runs = Path(__file__).resolve().parents[2] / "runs"
    if output.parent != runs.resolve():
        parser.error("运行结果目录必须是 experiments/runs/<批次>，与冻结题库和计划分开")
    private_root = Path(plan["private_root"]).resolve(strict=True)
    freeze_path = SUITE / "frozen.json"
    freeze = json.loads(freeze_path.read_text(encoding="utf-8"))
    if suite_assets() != freeze["assets"]:
        parser.error("题库摘要不符")
    verify_order(options.plan, freeze_path, freeze["snapshots"])
    frozen_plan = json.loads(options.plan.read_text(encoding="utf-8"))
    wanted = {options.case} if options.case else set(freeze["snapshots"])
    if set(plan["cases"]) != wanted or not wanted <= set(freeze["snapshots"]):
        parser.error("本机配置中的题目与所选冻结题目不符")
    with (options.plan.parent / frozen_plan["orderFile"]).open(newline="", encoding="utf-8") as stream:
        order = [
            {**entry, "id": entry["attempt"], "sequence": int(entry["sequence"]), "repeat": int(entry["repeat"])}
            for entry in csv.DictReader(stream) if entry["case"] in wanted
        ]
    plan.update(
        model=frozen_plan["codex"]["model"], effort=frozen_plan["codex"]["effort"],
        timeout_seconds=frozen_plan["limits"]["candidateSeconds"],
        acceptance_seconds=frozen_plan["limits"]["acceptanceSecondsPerCheck"],
    )
    if not plan.get("calibration_passed") or not plan.get("isolation_passed"):
        parser.error("校准与隔离检查必须通过")
    results = output / "results.csv"
    for entry in order:
        previous = output / "evidence" / entry["id"] / "result.json"
        if previous.exists():
            continue
        print(f"{entry['id']} {entry['case']} {entry['group']} start", flush=True)
        row = attempt(plan, entry, private_root, output)
        buffer = io.StringIO()
        writer = csv.DictWriter(buffer, fieldnames=list(row))
        if not results.exists():
            writer.writeheader()
        writer.writerow(row)
        with results.open("a", encoding="utf-8") as destination:
            destination.write(buffer.getvalue())
        print(entry["id"], row["status"], row["behavior_pass"], flush=True)
        if row["status"] == "error":
            events = output / row["evidence"] / "events.stdout"
            errors = [json.loads(line) for line in events.read_text(encoding="utf-8").splitlines() if line.startswith('{"type":"error"')]
            if any(re.search(r"usage limit|rate limit|quota|unauthorized|authenticat|ineligible", event.get("message", ""), re.I) for event in errors):
                raise SystemExit("账户或服务限制。已保存本次记录并暂停后续会话。")


if __name__ == "__main__":
    main()
