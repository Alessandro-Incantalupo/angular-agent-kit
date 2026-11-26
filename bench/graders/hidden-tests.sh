#!/usr/bin/env bash
# Grader 2, hidden tests: the task's specs, which the agent never sees, run on the trial's code in the
# grader workspace (the start state plus a Vitest target; see make-grader-ws.sh).
# Steps: reset the grader workspace; copy the trial's app source and libs in; delete every spec file the
# trial has (the agent's own tests are not graded); copy the task's oracle specs to the paths task.yaml
# names; run only those. Passes when the run exits 0 with at least one test and none failed.
# A task with oracle_specs_by_round (a flow with review rounds) runs the specs of rounds 0..$BENCH_ROUND.
# Usage: hidden-tests.sh <workspace> <task_dir>. Prints one JSON line: {"pass": bool, "details": str}.
set -uo pipefail
ws=$1
task=$(cd "$2" && pwd)
work=$(dirname "$(dirname "$ws")")
grader=$work/grader
log="$ws.tests.log"
export MISE_TRUSTED_CONFIG_PATHS=$work NX_DAEMON=false NX_NO_CLOUD=true NX_TUI=false CI=true
here=$(cd "$(dirname "$0")" && pwd)
# One grader workspace for every trial: the lock makes parallel trials (--workers) take turns, from the build onwards
exec 9> "$work/grader.lock"
flock 9
[ -d "$grader" ] || "$here/make-grader-ws.sh" "$work/base" "$grader" > /dev/null || { echo '{"pass": false, "details": "grader workspace could not be built"}'; exit 0; }
cd "$grader"
git checkout -q -- . && git clean -fdq
for d in apps/admin-dashboard/src libs; do
	rsync -a --delete --exclude node_modules --exclude dist --exclude grader-setup.ts "$ws/$d/" "$grader/$d/"
done
find apps/admin-dashboard/src libs -name '*.spec.ts' -not -path '*/node_modules/*' -delete
specs=$(python3 - "$task" <<'EOF'
import os, sys, yaml, shutil, pathlib
task = pathlib.Path(sys.argv[1])
conf = yaml.safe_load((task / "task.yaml").read_text())
if "oracle_specs_by_round" in conf:  # a flow with review rounds: the specs of rounds 0..BENCH_ROUND (default: all)
    by = {int(k): v for k, v in conf["oracle_specs_by_round"].items()}
    upto = int(os.environ.get("BENCH_ROUND") or max(by))
    spec = {s: d for r in sorted(by) if r <= upto for s, d in by[r].items()}
else:
    spec = conf["oracle_specs"]
for src, dest in spec.items():
    pathlib.Path(dest).parent.mkdir(parents=True, exist_ok=True)
    shutil.copy(task / src, dest)
    print(dest)
EOF
)
inc=()
for s in $specs; do inc+=(--include "$s"); done # paths from the workspace root
timeout 300 pnpm exec nx test admin-dashboard --skip-nx-cache --output-style=static "${inc[@]}" > "$log" 2>&1
t=$?
python3 - "$t" "$log" <<'EOF'
import json, re, sys
code, log = int(sys.argv[1]), open(sys.argv[2], errors="replace").read()
log = re.sub(r"\x1b\[[0-9;]*m", "", log)
m = re.search(r"^\s*Tests\s+(\d+ .*)$", log, re.M)
summary = m.group(1).strip() if m else "no test summary"
failed = re.findall(r"^\s*[×✗]\s+(.*?)(?:\s+\d+ms)?$", log, re.M)
build = re.search(r"✘ \[ERROR\] (.*)", log)
ran = bool(re.search(r"\d+ passed", summary))
ok = code == 0 and ran and "failed" not in summary
details = summary
if failed:
    details += "; failed: " + " | ".join(failed[:6])
if build and not ran:
    details += "; build error: " + build.group(1)[:200]
if code == 124:
    details += "; timed out"
print(json.dumps({"pass": ok, "details": details}))
EOF
