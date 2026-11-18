"""宿主侧证据采集；时间和源码状态是收到事件时的观察，不是工具执行钩子。"""

import hashlib
import json
import os
from pathlib import Path
import queue
import re
import signal
import subprocess
import threading
import time


def redact(text, replacements=()):
    for source, masked in replacements:
        text = text.replace(str(source), masked)
    text = re.sub(r"\b(?:sk-[a-zA-Z0-9_-]+|eyJ[a-zA-Z0-9_.-]{35,}|gh[pousr]_[a-zA-Z0-9_]{20,})", "<脱敏>", text)
    text = re.sub(r"(?i)(Bearer\s+)[^\s\"']+", r"\1<脱敏>", text)
    return re.sub(r'''(?i)((?:[\w]*API_KEY|ACCESS_TOKEN|REFRESH_TOKEN|PASSWORD)\s*[=:]\s*)["']?[^\s"',}]+["']?''', r"\1<脱敏>", text)


def dump(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def redact_value(value, mask):
    if isinstance(value, str):
        return mask(value)
    if isinstance(value, dict):
        return {mask(str(key)): ("<脱敏>" if re.fullmatch(r"(?i)(?:.*api_key|access_token|refresh_token|password|authorization)", str(key)) else redact_value(item, mask)) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [redact_value(item, mask) for item in value]
    return value


def read_evidence(events, plugin_root):
    """命令提及与实际返回正文分别记录，不以复合命令退出码推断读取。"""
    if not plugin_root or not Path(plugin_root).is_dir():
        return []
    documents = {str(path.relative_to(plugin_root)): path.read_text() for path in Path(plugin_root).rglob("*.md")}
    records = []
    for position, line in enumerate(events.splitlines(), 1):
        try:
            event = json.loads(line)
        except ValueError:
            continue
        item = event.get("item", {})
        if event.get("type") != "item.completed" or item.get("type") != "command_execution":
            continue
        command = item.get("command", "")
        output = item.get("aggregated_output", "")
        if str(plugin_root) not in command:
            continue
        mentioned = set(re.findall(r"skills/[\w-]+/SKILL\.md|references/guidance/[\w.-]+\.md", command))
        for match in re.findall(r"references/guidance/\{([^}]+)\}\.md", command):
            mentioned.update(f"references/guidance/{name}.md" for name in match.split(","))
        for name in sorted(mentioned):
            body = documents.get(name, "").strip()
            full = bool(body) and body in output
            excerpt = any(len(part.strip()) >= 60 and part.strip() in output for part in body.splitlines())
            records.append({"source_line": position, "item_id": item.get("id"), "path": name,
                            "shell_exit_code": item.get("exit_code"),
                            "content_status": "full_body_returned" if full else ("excerpt_returned" if excerpt else "unconfirmed"),
                            "truncation": "marker_present" if re.search(r"truncat|tokens omitted", output, re.I) else "not_reported"})
    return records


class Capture:
    def __init__(self, directory, workspace, private_root):
        self.directory = Path(directory)
        self.directory.mkdir(parents=True, exist_ok=True)
        self.workspace = Path(workspace)
        self.replacements = [(str(workspace), "<工作区>"), (str(private_root), "<临时批次目录>"), (str(Path.home()), "<用户目录>")]
        # Exclusive creation keeps collection/reformatting from silently destroying full events.
        self.events = (self.directory / "session-events.jsonl").open("x", encoding="utf-8")
        self.stderr = (self.directory / "session-stderr.txt").open("x", encoding="utf-8")
        self.started = time.monotonic()
        self.overhead = 0.0
        self.active = set()
        self.state = {}
        self.state_id = -1
        self.signatures = {}
        self.objects = self.directory / "objects"
        self.objects.mkdir(exist_ok=True)
        self.snapshot("initial")

    def mask(self, text):
        return redact(text, self.replacements)

    def save_json(self, name, value):
        # Round-trip strings so path/credential masking cannot break JSON quoting.
        dump(self.directory / name, redact_value(value, self.mask))

    def append(self, name, value):
        with (self.directory / name).open("a", encoding="utf-8") as stream:
            stream.write(json.dumps(value, ensure_ascii=False) + "\n")

    def store(self, data):
        original = hashlib.sha256(data).hexdigest()
        try:
            kept = self.mask(data.decode("utf-8")).encode("utf-8")
        except UnicodeDecodeError:
            # Binary edits remain in the final Git binary patch; no unchecked binary log blobs.
            return {"sha256": original, "object": None, "retention": "binary_final_patch_only"}
        digest = hashlib.sha256(kept).hexdigest()
        path = self.objects / digest
        if not path.exists():
            path.write_bytes(kept)
        return {"sha256": original, "object": "objects/" + digest, "stored_sha256": digest, "redacted": kept != data}

    def snapshot(self, reason):
        start = time.monotonic()
        names = subprocess.check_output(["git", "-C", str(self.workspace), "ls-files", "--cached", "--others", "--exclude-standard", "-z"],
                                        env={**os.environ, "GIT_OPTIONAL_LOCKS": "0", "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_COUNT": "0"}).decode().split("\0")
        current = {}
        changes = {}
        for name in sorted(set(names) - {""}):
            path = self.workspace / name
            try:
                stat = path.lstat()
                signature = (stat.st_mtime_ns, stat.st_ctime_ns, stat.st_size, stat.st_mode)
                previous = self.signatures.get(name)
                if previous and previous[0] == signature:
                    record = previous[1]
                elif path.is_symlink():
                    record = {"link": self.mask(os.readlink(path)), "mode": stat.st_mode}
                elif path.is_file():
                    data = path.read_bytes()
                    record = {"sha256": hashlib.sha256(data).hexdigest(), "mode": stat.st_mode}
                    if self.state_id >= 0 and self.state.get(name) != record:
                        record.update(self.store(data))
                    self.signatures[name] = (signature, record)
                else:
                    continue
            except FileNotFoundError:
                continue
            except OSError as error:
                record = {"unavailable": type(error).__name__}
            current[name] = record
            if self.state.get(name) != record:
                changes[self.mask(name)] = record
        changes.update({self.mask(name): None for name in self.state.keys() - current.keys()})
        if changes or self.state_id < 0:
            self.state_id += 1
            self.append("states.jsonl", {"state_id": self.state_id, "reason": reason, "changes": changes})
        self.state = current
        self.overhead += time.monotonic() - start
        return self.state_id

    def observe(self, line):
        received_ns = time.time_ns()
        try:
            event = json.loads(line)
            # Mask decoded strings: JSON escaped home paths and credentials are covered too.
            clean = redact_value(event, self.mask)
        except ValueError:
            clean = {"type": "unparsed_stdout", "text": self.mask(line.rstrip("\n"))}
        self.events.write(json.dumps(clean, ensure_ascii=False) + "\n")
        self.events.flush()
        item = event.get("item", {}) if "event" in locals() else {}
        kind = event.get("type") if "event" in locals() else None
        state = self.state_id
        if item.get("type") in ("command_execution", "file_change"):
            state = self.snapshot(str(kind) + ":" + str(item.get("id")))
        identifier = item.get("id")
        overlapping = sorted(self.active - {identifier})
        if item.get("type") == "command_execution":
            if kind == "item.started":
                self.active.add(identifier)
            elif kind == "item.completed":
                self.active.discard(identifier)
        self.append("observations.jsonl", {"received_at_ns": received_ns,
                    "elapsed_seconds": round(time.monotonic() - self.started, 6),
                    "type": kind, "item_id": identifier, "state_id": state,
                    "overlapping_commands": overlapping})

    def finish(self, status):
        self.snapshot("candidate_stopped")
        self.events.close()
        self.stderr.close()
        self.save_json("capture.json", {"schema": 1, "status": status, "capture_seconds": round(self.overhead, 6),
                        "source_coverage": "git cached and non-ignored untracked files; symlinks not followed",
                        "timing": "host receipt time; snapshots are observations, not atomic execution hooks",
                        "initial_content": "rebuild from frozen snapshot; subsequent text versions in objects/",
                        "in_flight_commands": sorted(self.active), "event_sha256": hashlib.sha256((self.directory / "session-events.jsonl").read_bytes()).hexdigest()})


def run_observed(command, cwd, env, timeout, input_text, capture):
    """流式保存可见事件；超时和异常时终止整个进程组并保存已收到的证据。"""
    start = time.monotonic()
    process = subprocess.Popen(command, cwd=cwd, env=env, stdin=subprocess.PIPE if input_text is not None else subprocess.DEVNULL,
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace", start_new_session=True)
    lines = queue.Queue()
    def reader(pipe, label):
        try:
            for line in pipe:
                lines.put((label, line))
        finally:
            pipe.close()
            lines.put((label, None))
    threads = [threading.Thread(target=reader, args=(pipe, label), daemon=True) for label, pipe in (("stdout", process.stdout), ("stderr", process.stderr))]
    for thread in threads:
        thread.start()
    streams = {"stdout": [], "stderr": []}
    status = "completed"
    try:
        if input_text is not None:
            process.stdin.write(input_text)
            process.stdin.close()
        ended = 0
        while ended < 2:
            if time.monotonic() - start >= timeout and status != "timeout":
                status = "timeout"
                if process.poll() is None:
                    os.killpg(process.pid, signal.SIGKILL)
            try:
                label, line = lines.get(timeout=.05)
            except queue.Empty:
                continue
            if line is None:
                ended += 1
            else:
                streams[label].append(line)
                if label == "stdout":
                    capture.observe(line)
                else:
                    capture.stderr.write(capture.mask(line))
                    capture.stderr.flush()
        process.wait()
    except BaseException:
        status = "interrupted"
        if process.poll() is None:
            os.killpg(process.pid, signal.SIGKILL)
        process.wait()
        raise
    finally:
        for thread in threads:
            thread.join(timeout=1)
        capture.finish(status)
    return process.returncode, "".join(streams["stdout"]), "".join(streams["stderr"]), round(time.monotonic() - start, 3), status
