import hashlib, json, pathlib, re
snapshot = pathlib.Path("/tmp/pstack-research-2026-11-02/research-snapshot.json")
report = pathlib.Path("/Volumes/SanDisk/Workspace/praxis/docs/research/pstack-analysis-2026-11-02.md")
data = json.loads(snapshot.read_text())
text = report.read_text()
errors = []
references = re.findall(r"https://github\\.com/cursor/plugins/blob/([a-f0-9]+)/([^\\s)#]+)#L(\\d+)(?:-L(\\d+))?", text)
# Use a literal pattern below so this audit is independent of JavaScript escaping.
references = re.findall(r"https://github\.com/cursor/plugins/blob/([a-f0-9]+)/([^\s)#]+)#L(\d+)(?:-L(\d+))?", text)
for sha, file, start, end in references:
    if sha != data["sha"]:
        errors.append("Wrong commit: " + file)
    if file not in data["sources"]:
        errors.append("Unread source: " + file)
        continue
    lines = len(data["sources"][file].splitlines())
    if not 1 <= int(start) <= int(end or start) <= lines:
        errors.append("Invalid line range: " + file)
metadata = {item["path"]: item for item in data["files"]}
verified_blobs = 0
for file, content in data["sources"].items():
    if file not in metadata:
        continue
    raw = content.encode()
    actual = hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()
    if actual != metadata[file]["sha"]:
        errors.append("Blob mismatch: " + file)
    verified_blobs += 1
paths = list(metadata)
counts = {
    "normal_skills": sum(p.startswith("pstack/skills/") and p.endswith("/SKILL.md") for p in paths),
    "principle_skills": sum(p.startswith("pstack/skills/principle-") and p.endswith("/SKILL.md") for p in paths),
    "playbooks": sum(p.startswith("pstack/skills/poteto-mode/playbooks/") for p in paths),
    "agents": sum(p.startswith("pstack/agents/") for p in paths),
    "benny_skills": sum(p.startswith("pstack/automations/benny/") and p.endswith("/SKILL.md") for p in paths),
}
if counts != {"normal_skills": 58, "principle_skills": 24, "playbooks": 23, "agents": 2, "benny_skills": 3}:
    errors.append("Inventory mismatch")
if len(references) < 100:
    errors.append("Reference parser returned unexpectedly few citations")
if data["truncated"]:
    errors.append("Tree was truncated")
result = {
    "scenario": "Static pstack research report: pinned source inventory, exact downloaded blob integrity, cited source existence and line-range validity",
    "invocation": "python3 .omo/evidence/pstack-research-2026-11-02/validate.py",
    "observable": "exit 0, result PASS, errors empty; 182 valid pinned source citations; inventory 58/24/23/2/3",
    "result": "PASS" if not errors else "FAIL",
    "upstream_commit": data["sha"],
    "report": str(report),
    "report_bytes": report.stat().st_size,
    "report_sha256": hashlib.sha256(report.read_bytes()).hexdigest(),
    "source_snapshot": str(snapshot),
    "source_files_retrieved": len(data["sources"]),
    "pstack_blobs_verified_against_tree": verified_blobs,
    "pinned_line_citations": len(references),
    "counts": counts,
    "errors": errors,
    "limits": "Static research only. No upstream executable, test suite, plugin installation, automation or live service integration was executed.",
    "semantic_spot_checks": ["poteto-mode: triggers 13-37, principles 39-80, autonomy 82-90, playbooks 122-150", "architect: multiple structural candidates and optional checkpoint", "show-me-your-work: append-only records, transcript audit, independent review", "statechart: limits and code replay; atomic output publish", "watch-pr: missing checks fail closed; no merge execution", "Benny: dormant pack; trusted thread marker; draft PR only"],
}
out = pathlib.Path(".omo/evidence/pstack-research-2026-11-02/validation.json")
out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
print(json.dumps(result, ensure_ascii=False, indent=2))
raise SystemExit(bool(errors))

