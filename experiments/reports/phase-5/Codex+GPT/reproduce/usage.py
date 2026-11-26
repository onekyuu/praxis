"""按组、阶段和会话复算公开用量。仅依赖 Python 标准库。"""
import csv
from collections import Counter
from pathlib import Path

USAGE = Path(__file__).resolve().parents[1] / "evidence" / "usage.csv"
stages = ("first", "rework")
counts = ("input_tokens", "cached_input_tokens", "output_tokens",
          "reasoning_output_tokens", "total_tokens")


def read_usage(path):
    groups = {}
    seen = set()
    with path.open(encoding="utf-8", newline="") as stream:
        for row in csv.DictReader(stream):
            group, stage, session = (row[k] for k in ("group", "stage", "session"))
            key = (group, stage, session)
            if key in seen or stage not in stages or group not in ("A", "B"):
                raise ValueError(f"无效会话记录 {key}")
            seen.add(key)
            values = {k: int(row[k]) for k in counts}
            if (min(values.values()) < 0
                    or values["input_tokens"] + values["output_tokens"] != values["total_tokens"]
                    or values["cached_input_tokens"] > values["input_tokens"]
                    or values["reasoning_output_tokens"] > values["output_tokens"]):
                raise ValueError(f"token 分项不一致 {key}")
            groups.setdefault((group, stage), Counter()).update(values)
    return groups


def main():
    usage = read_usage(USAGE)
    for group in ("A", "B"):
        usage[group, "total"] = usage[group, "first"] + usage[group, "rework"]
    print("阶段           A             B        B − A     相对 A")
    for stage in (*stages, "total"):
        a, b = (usage[g, stage]["total_tokens"] for g in ("A", "B"))
        print(f"{stage:6s} {a:12,d}  {b:12,d}  {b-a:11,d}  {(b-a)/a:8.1%}")


if __name__ == "__main__":
    main()
