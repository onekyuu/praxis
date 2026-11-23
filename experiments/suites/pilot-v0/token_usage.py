"""从 Codex stdout 与各会话的累计用量记录复算一次尝试。"""

import json
from collections import Counter


FIELDS = ("input_tokens", "cached_input_tokens", "output_tokens")


def json_events(lines):
    for line in lines:
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if isinstance(event, dict):
            yield event


def token_counts(data):
    counts = data if isinstance(data, dict) else {}
    return {
        field: value if type(value := counts.get(field)) is int and value >= 0 else None
        for field in FIELDS
    }


def add_counts(sessions):
    total = {}
    for field in FIELDS:
        counts = [session["usage"][field] for session in sessions]
        total[field] = None if None in counts else sum(counts)
    return total


def unreported_session(session_id, parent=None, agent_path=None):
    return {"session_id": session_id, "parent_session_id": parent, "agent_path": agent_path,
            "role": "subagent" if parent else "main", "model": None, "usage": token_counts(None)}


def read_rollout(path):
    meta = {}
    models = set()
    active_model = None
    snapshot = None
    complete = False
    pending_spawns = set()
    spawn_replies = {}
    inherited = False
    with path.open(encoding="utf-8", errors="replace") as stream:
        for event in json_events(stream):
            payload = event.get("payload") or {}
            event_type = event.get("type")
            kind = payload.get("type")
            if event_type == "session_meta":
                if not meta:
                    meta = payload
                elif payload.get("id") != meta.get("id"):
                    inherited = True
                continue
            if inherited:
                # A fork copies history before the host applies the child's own settings.
                if event_type == "event_msg" and kind == "thread_settings_applied":
                    inherited = False
                continue
            if event_type == "turn_context":
                active_model = payload.get("model") or None
            elif event_type == "event_msg":
                if kind == "token_count" and (info := payload.get("info")):
                    cumulative = info.get("total_token_usage")
                    if cumulative is not None and cumulative != snapshot:
                        models.add(active_model)
                        snapshot = cumulative
                elif kind in ("task_started", "task_complete", "turn_aborted"):
                    complete = kind == "task_complete"
            elif event_type == "response_item":
                call_id = payload.get("call_id")
                if kind == "function_call" and payload.get("name") == "spawn_agent" and call_id not in spawn_replies:
                    pending_spawns.add(call_id)
                elif kind == "function_call_output" and call_id in pending_spawns:
                    pending_spawns.remove(call_id)
                    output = payload.get("output")
                    reply = next(json_events([output]), {}) if isinstance(output, str) else {}
                    spawn_replies[call_id] = reply.get("task_name")
    if not meta.get("id"):
        return None
    source = meta.get("source")
    subagent = source.get("subagent") if isinstance(source, dict) else None
    spawn = (subagent.get("thread_spawn") or {}) if isinstance(subagent, dict) else {}
    return {
        "session_id": meta["id"],
        "parent_session_id": spawn.get("parent_thread_id"),
        "agent_path": spawn.get("agent_path"),
        "role": spawn.get("agent_role") or ("subagent" if spawn else "main"),
        "model": next(iter(models)) if len(models) == 1 else None,
        "usage": token_counts(snapshot if complete else None),
    }, list(spawn_replies.values()) + [None] * len(pending_spawns)


def collect_usage(events, rollouts, attempt, *, multi_agent=False):
    """保留会话级用量，并仅对已确认范围的用量计算任务合计。"""
    root_id = None
    completed = {}
    reported_children = set()
    for event in json_events(events.splitlines()):
        if event.get("type") == "thread.started":
            root_id = event.get("thread_id")
        elif event.get("type") == "turn.completed":
            completed = event
        elif event.get("type") == "item.completed":
            item = event.get("item") or {}
            if (item.get("type"), item.get("tool"), item.get("status")) == (
                "collab_tool_call", "spawn_agent", "completed"
            ):
                parent = item.get("sender_thread_id") or root_id
                reported_children.update((parent, child) for child in item.get("receiver_thread_ids", []))
    stdout = token_counts(completed.get("usage"))

    children = {}
    reports = {}
    for path in sorted(rollouts.rglob("rollout-*.jsonl")):
        if (report := read_rollout(path)) is None:
            continue
        session, spawned_paths = report
        session_id = session["session_id"]
        stored, previous_paths = reports.setdefault(session_id, report)
        if (stored, previous_paths) != report:
            # 文件排序无法证明哪份会话副本包含最终用量。
            stored["usage"] = token_counts(None)
            if stored["model"] != session["model"]:
                stored["model"] = None
            if session["parent_session_id"]:
                reported_children.add((session["parent_session_id"], session_id))
            reports[session_id] = (stored, list(dict.fromkeys(previous_paths + spawned_paths)))
    for session, _ in reports.values():
        if session["parent_session_id"]:
            children.setdefault(session["parent_session_id"], []).append(session)

    has_root_rollout = root_id in reports
    root = reports[root_id][0] if has_root_rollout else unreported_session(root_id)
    sessions = [root]
    seen = {root_id}
    for parent in sessions:
        for child in children.get(parent["session_id"], []):
            if child["session_id"] not in seen:
                seen.add(child["session_id"])
                sessions.append(child)

    paths = Counter((session["parent_session_id"], session["agent_path"])
                    for session in sessions if session["agent_path"])
    missing = []
    for parent, child in sorted(reported_children, key=lambda entry: (entry[0] or "", entry[1])):
        if parent in seen and child not in seen:
            missing.append(unreported_session(child, parent))
            seen.add(child)
    for session in sessions:
        parent = session["session_id"]
        if parent not in reports:
            continue
        for path in reports[parent][1]:
            if paths[parent, path]:
                paths[parent, path] -= 1
            else:
                missing.append(unreported_session(None, parent, path))
    sessions.extend(missing)

    declared_scope = completed.get("usage_scope")
    legacy_single = not multi_agent and len(sessions) == 1
    matches_rollout = any(value is not None for value in stdout.values()) and stdout == root["usage"]
    total = token_counts(None)
    scope = "unknown"
    if declared_scope == "task":
        scope, total = "task", stdout
    elif declared_scope == "session" or (declared_scope is None and (legacy_single or matches_rollout)):
        scope = "session"
        if not has_root_rollout:
            root["usage"] = stdout
        if legacy_single or has_root_rollout:
            total = add_counts(sessions)
    return {"attempt": attempt, "stdout_scope": scope, "sessions": sessions, "total": total}
