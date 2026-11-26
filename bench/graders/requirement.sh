#!/usr/bin/env bash
# Grader, requirement: the one source check a task asks for in words (e.g. "convert to Signal Forms":
# no Reactive Forms left). Reads task.yaml `requirement: {file, absent: [...], present: [...]}`.
# Usage: requirement.sh <workspace> <task_dir>. Prints one JSON line: {"pass": bool, "details": str}.
set -uo pipefail
python3 - "$1" "$(cd "$2" && pwd)" <<'PY'
import json, re, sys, yaml, pathlib
ws, task = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
req = yaml.safe_load((task / "task.yaml").read_text())["requirement"]
f = ws / req["file"]
if not f.exists():
    print(json.dumps({"pass": False, "details": f"missing: {req['file']}"})); sys.exit()
src = f.read_text()
left = [w for w in req.get("absent", []) if re.search(r"\b" + re.escape(w) + r"\b", src)]
missing = [w for w in req.get("present", []) if w not in src]
ok = not left and not missing
print(json.dumps({"pass": ok, "details": "ok" if ok else f"still there: {left}; missing: {missing}"}))
PY
