"""采集器用本地进程验证，不调用模型。"""

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "suites/pilot-v0"))
import run
from evidence import Capture, redact, read_evidence, run_observed


class EvidenceTests(unittest.TestCase):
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
