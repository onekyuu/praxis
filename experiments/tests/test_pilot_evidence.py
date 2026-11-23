"""采集器用本地进程验证，不调用模型。"""

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import tomllib
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "suites/pilot-v0"))
import run
from evidence import Capture, redact, read_evidence, run_observed


def tokens(input_tokens, cached_input_tokens, output_tokens):
    return {
        "input_tokens": input_tokens,
        "cached_input_tokens": cached_input_tokens,
        "output_tokens": output_tokens,
    }


def jsonl(*events):
    return "\n".join(json.dumps(event) for event in events)


def rollout(directory, session, snapshots, *, parent=None, agent_path=None, role=None,
            model="observed-model", events=(), complete=True):
    source = "exec" if parent is None else {"subagent": {"thread_spawn": {
        "parent_thread_id": parent, "agent_path": agent_path, "agent_role": role,
    }}}
    records = [
        {"type": "session_meta", "payload": {"id": session, "source": source}},
        {"type": "turn_context", "payload": {"model": model}},
        {"type": "event_msg", "payload": {"type": "task_started"}},
        *events,
        *({"type": "event_msg", "payload": {
            "type": "token_count", "info": {"total_token_usage": sample},
        }} for sample in snapshots),
    ]
    if complete:
        records.append({"type": "event_msg", "payload": {"type": "task_complete"}})
    (directory / f"rollout-{session}.jsonl").write_text(jsonl(*records), encoding="utf-8")


def completion(session, usage, **scope):
    return jsonl({"type": "thread.started", "thread_id": session},
                 {"type": "turn.completed", "usage": usage, **scope})


def spawned(call_id, agent_path):
    return (
        {"type": "response_item", "payload": {
            "type": "function_call", "name": "spawn_agent", "call_id": call_id,
        }},
        {"type": "response_item", "payload": {
            "type": "function_call_output", "call_id": call_id,
            "output": json.dumps({"task_name": agent_path}),
        }},
    )


class EvidenceTests(unittest.TestCase):
    def test_task_totals_add_each_session_once_and_keep_host_metadata(self):
        with tempfile.TemporaryDirectory() as tmp:
            sessions = Path(tmp)
            rollout(sessions, "root", [tokens(45, 12, 3), tokens(120, 48, 7), tokens(120, 48, 7)])
            rollout(sessions, "review", [tokens(60, 25, 4), tokens(60, 25, 4)],
                    parent="root", agent_path="/root/audit", role="reviewer", model="review-model")
            rollout(sessions, "nested", [tokens(15, 6, 2)], parent="review", agent_path="/root/audit/nested")
            rollout(sessions, "unrelated", [tokens(999, 800, 111)])

            usage = run.collect_usage(completion("root", tokens(120, 48, 7)), sessions, "attempt-01",
                                      multi_agent=True)

            self.assertEqual(usage["attempt"], "attempt-01")
            self.assertEqual(usage["total"], tokens(195, 79, 13))
            details = {item["session_id"]: item for item in usage["sessions"]}
            self.assertEqual(set(details), {"root", "review", "nested"})
            self.assertEqual(details["root"]["role"], "main")
            self.assertEqual(details["review"]["parent_session_id"], "root")
            self.assertEqual(details["review"]["role"], "reviewer")
            self.assertEqual(details["review"]["model"], "review-model")
            self.assertEqual(details["review"]["usage"], tokens(60, 25, 4))
            self.assertEqual(details["nested"]["parent_session_id"], "review")

    def test_forked_rollout_keeps_child_identity_and_model_after_inherited_metadata(self):
        with tempfile.TemporaryDirectory() as tmp:
            sessions = Path(tmp)
            rollout(sessions, "root", [tokens(120, 48, 7)], model="parent-model",
                    events=spawned("call-one", "/root/review"))
            rollout(sessions, "child", [tokens(60, 25, 4)], parent="root", agent_path="/root/review",
                    model="parent-model", events=(
                {"type": "session_meta", "payload": {"id": "root", "source": "exec"}},
                *spawned("copied-call", "/root/review"),
                {"type": "event_msg", "payload": {"type": "turn_aborted"}},
                {"type": "event_msg", "payload": {"type": "thread_settings_applied"}},
                {"type": "event_msg", "payload": {"type": "task_started"}},
                {"type": "turn_context", "payload": {"model": "child-model"}},
            ))

            usage = run.collect_usage(completion("root", tokens(120, 48, 7)),
                                      sessions, "fork", multi_agent=True)

            details = {item["session_id"]: item for item in usage["sessions"]}
            self.assertEqual(usage["total"], tokens(180, 73, 11))
            self.assertEqual(details["child"]["parent_session_id"], "root")
            self.assertEqual(details["child"]["model"], "child-model")

    def test_keeps_a_legacy_stdout_only_total(self):
        with tempfile.TemporaryDirectory() as tmp:
            values = tokens(120, 48, 7)
            usage = run.collect_usage(jsonl({"type": "turn.completed", "usage": values}),
                                      Path(tmp), "old-attempt")

            self.assertEqual(usage["total"], values)
            self.assertIsNone(usage["sessions"][0]["session_id"])
            self.assertIsNone(usage["sessions"][0]["model"])

    def test_uses_a_reported_task_total_without_adding_children_again(self):
        with tempfile.TemporaryDirectory() as tmp:
            sessions = Path(tmp)
            rollout(sessions, "root", [tokens(120, 48, 7)])
            rollout(sessions, "child", [tokens(60, 25, 4)], parent="root")

            usage = run.collect_usage(
                completion("root", tokens(180, 73, 11), usage_scope="task"),
                sessions, "aggregate", multi_agent=True,
            )

            self.assertEqual(usage["total"], tokens(180, 73, 11))
            self.assertEqual(usage["sessions"][0]["usage"], tokens(120, 48, 7))

    def test_does_not_assign_a_task_total_to_an_unreported_main_session(self):
        with tempfile.TemporaryDirectory() as tmp:
            sessions = Path(tmp)
            rollout(sessions, "child", [tokens(60, 25, 4)], parent="root")

            usage = run.collect_usage(
                completion("root", tokens(180, 73, 11), usage_scope="task"),
                sessions, "aggregate", multi_agent=True,
            )

            self.assertEqual(usage["total"], tokens(180, 73, 11))
            self.assertEqual(usage["sessions"][0]["usage"], tokens(None, None, None))

    def test_missing_child_from_a_real_spawn_shape_leaves_the_task_total_unknown(self):
        with tempfile.TemporaryDirectory() as tmp:
            sessions = Path(tmp)
            initial = spawned("call-one", "/root/review")
            rollout(sessions, "root", [tokens(120, 48, 7)], events=(
                *initial, *initial, *spawned("call-two", "/root/missing"),
            ))
            rollout(sessions, "child", [tokens(60, 25, 4)], parent="root", agent_path="/root/review")

            usage = run.collect_usage(completion("root", tokens(120, 48, 7)), sessions,
                                      "missing", multi_agent=True)

            self.assertEqual(usage["total"], tokens(None, None, None))
            self.assertEqual(len(usage["sessions"]), 3)
            missing = usage["sessions"][-1]
            self.assertIsNone(missing["session_id"])
            self.assertEqual(missing["parent_session_id"], "root")
            self.assertEqual(missing["agent_path"], "/root/missing")
            self.assertEqual(missing["usage"], tokens(None, None, None))

    def test_missing_child_with_a_reported_id_is_retained_even_for_a_known_task_total(self):
        with tempfile.TemporaryDirectory() as tmp:
            events = jsonl(
                {"type": "thread.started", "thread_id": "root"},
                {"type": "item.completed", "item": {
                    "type": "collab_tool_call", "tool": "spawn_agent", "status": "completed",
                    "sender_thread_id": "root", "receiver_thread_ids": ["child"],
                }},
                {"type": "turn.completed", "usage_scope": "task", "usage": tokens(180, 73, 11)},
            )
            usage = run.collect_usage(events, Path(tmp), "partial-aggregate", multi_agent=True)

            self.assertEqual(usage["total"], tokens(180, 73, 11))
            self.assertEqual(usage["sessions"][-1]["session_id"], "child")
            self.assertEqual(usage["sessions"][-1]["parent_session_id"], "root")
            self.assertEqual(usage["sessions"][-1]["usage"], tokens(None, None, None))

    def test_child_with_no_terminal_checkpoint_does_not_enable_a_partial_total(self):
        with tempfile.TemporaryDirectory() as tmp:
            sessions = Path(tmp)
            rollout(sessions, "root", [tokens(120, 48, 7)])
            rollout(sessions, "child", [tokens(30, 20, 2)], parent="root", complete=False)
            usage = run.collect_usage(completion("root", tokens(120, 48, 7)),
                                      sessions, "interrupted", multi_agent=True)

            self.assertEqual(usage["sessions"][1]["usage"], tokens(None, None, None))
            self.assertEqual(usage["total"], tokens(None, None, None))

    def test_conflicting_copies_of_one_session_cannot_produce_a_known_total(self):
        with tempfile.TemporaryDirectory() as tmp:
            sessions = Path(tmp)
            rollout(sessions, "root", [tokens(120, 48, 7)])
            rollout(sessions, "child", [tokens(60, 25, 4)], parent="root")
            (sessions / "rollout-child.jsonl").rename(sessions / "rollout-a-copy.jsonl")
            rollout(sessions, "child", [tokens(30, 20, 2)], parent="root")
            usage = run.collect_usage(completion("root", tokens(120, 48, 7)),
                                      sessions, "conflict", multi_agent=True)

            self.assertEqual(len(usage["sessions"]), 2)
            self.assertEqual(usage["sessions"][1]["usage"], tokens(None, None, None))
            self.assertEqual(usage["total"], tokens(None, None, None))

    def test_a_main_only_stdout_total_does_not_prove_child_inventory_is_complete(self):
        with tempfile.TemporaryDirectory() as tmp:
            sessions = Path(tmp)
            rollout(sessions, "child", [tokens(60, 25, 4)], parent="root")
            usage = run.collect_usage(
                completion("root", tokens(120, 48, 7), usage_scope="session"),
                sessions, "no-root-rollout", multi_agent=True,
            )

            self.assertEqual(usage["sessions"][0]["usage"], tokens(120, 48, 7))
            self.assertEqual(usage["total"], tokens(None, None, None))

    def test_profile_enables_multi_agent_only_for_an_opted_in_batch(self):
        with tempfile.TemporaryDirectory() as tmp:
            profile = Path(tmp)
            run.write_profile(profile, "", profile, [], None, [])
            legacy = tomllib.loads((profile / "config.toml").read_text())
            run.write_profile(profile, "", profile, [], None, [], multi_agent=True)
            enabled = tomllib.loads((profile / "config.toml").read_text())

            self.assertFalse(legacy["features"]["multi_agent_v2"])
            self.assertTrue(enabled["features"]["multi_agent_v2"])
            self.assertEqual(legacy["permissions"], enabled["permissions"])

    def test_read_output_survives_later_command_failure(self):
        with tempfile.TemporaryDirectory() as tmp:
            plugin = Path(tmp)
            skill = plugin / "skills/debug/SKILL.md"
            skill.parent.mkdir(parents=True)
            skill.write_text("# Debug\n\nUnique project contract discovery rule.\n")
            events = json.dumps({"type": "item.completed", "item": {
                "type": "command_execution", "id": "c1", "exit_code": 1,
                "command": f"cat {skill} && rg missing README.md",
                "aggregated_output": skill.read_text()}})
            reads = read_evidence(events, plugin)
            self.assertEqual(reads[0]["content_status"], "full_body_returned")
            usage, paths = run.response_metrics(events, plugin)
            self.assertEqual(paths, ["skills/debug/SKILL.md"])
            empty = events.replace("# Debug\\n\\nUnique project contract discovery rule.\\n", "")
            self.assertEqual(read_evidence(empty, plugin)[0]["content_status"], "unconfirmed")

    def test_redaction_handles_credentials_and_paths(self):
        text = 'OPENAI_API_KEY="test-secret" Authorization: Bearer abc.def /Users/alice/project sk-abc123'
        masked = redact(text, [("/Users/alice", "<用户目录>")])
        for secret in ("test-secret", "abc.def", "/Users/alice", "sk-abc123"):
            self.assertNotIn(secret, masked)

    def test_events_link_test_output_to_source_versions_and_keep_stderr(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            work = root / "project"
            work.mkdir()
            subprocess.run(["git", "init", "-q", str(work)], check=True)
            source = work / "feature.py"
            source.write_text("result = False\n")
            subprocess.run(["git", "-C", str(work), "add", "."], check=True)
            capture = Capture(root / "evidence", work, root)
            script = '''
import json, pathlib, sys, time
def event(t, output=""):
    print(json.dumps({"type":t,"item":{"id":"test1","type":"command_execution","command":"python -m unittest","exit_code":1 if output else None,"aggregated_output":output}}),flush=True)
event("item.started")
time.sleep(.2)
pathlib.Path("feature.py").write_text("result = True\\n")
pathlib.Path("test_feature.py").write_text("assert result is True\\n")
event("item.completed", "FAIL: test_contract\\nFAILED (failures=1)\\n")
print("diagnostic", file=sys.stderr,flush=True)
'''
            result = run_observed([sys.executable, "-c", script], work, os.environ, 5, None, capture)
            self.assertEqual(result[0], 0)
            self.assertIn("diagnostic", result[2])
            records = [json.loads(line) for line in (capture.directory / "observations.jsonl").read_text().splitlines()]
            commands = [r for r in records if r.get("item_id") == "test1"]
            self.assertEqual(len(commands), 2)
            self.assertNotEqual(commands[0]["state_id"], commands[1]["state_id"])
            self.assertEqual(commands[1]["overlapping_commands"], [])
            self.assertIn("FAIL: test_contract", (capture.directory / "session-events.jsonl").read_text())
            states = [json.loads(line) for line in (capture.directory / "states.jsonl").read_text().splitlines()]
            added = next(s["changes"] for s in states if "test_feature.py" in s["changes"])
            stored = capture.directory / added["test_feature.py"]["object"]
            self.assertEqual(stored.read_text(), "assert result is True\n")

    def test_timeout_preserves_partial_events_and_final_state(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            work = root / "project"
            work.mkdir()
            subprocess.run(["git", "init", "-q", str(work)], check=True)
            capture = Capture(root / "evidence", work, root)
            script = 'import time; print(\'{"type":"turn.started"}\',flush=True); time.sleep(30)'
            result = run_observed([sys.executable, "-c", script], work, os.environ, .15, None, capture)
            self.assertEqual(result[4], "timeout")
            self.assertIn("turn.started", (capture.directory / "session-events.jsonl").read_text())
            self.assertTrue((capture.directory / "capture.json").exists())

    def test_original_archive_cannot_be_overwritten(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            work = root / "project"
            work.mkdir()
            subprocess.run(["git", "init", "-q", str(work)], check=True)
            capture = Capture(root / "evidence", work, root)
            capture.observe(json.dumps({"type": "item.completed", "item": {"type": "agent_message", "text": 'OPENAI_API_KEY="test-secret"'}}))
            capture.finish("completed")
            event = json.loads((capture.directory / "session-events.jsonl").read_text())
            self.assertNotIn("test-secret", event["item"]["text"])
            with self.assertRaises(FileExistsError):
                Capture(root / "evidence", work, root)


if __name__ == "__main__":
    unittest.main()
