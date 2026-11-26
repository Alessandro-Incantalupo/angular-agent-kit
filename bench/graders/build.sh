#!/usr/bin/env bash
# Grader 1, build: the development build of the app with strict templates, on the trial's code.
# The tsconfig files are put back to the start state first, so a run can't pass by turning the
# strict checks off (the change is reported in details).
# Usage: build.sh <workspace> <task_dir>. Prints one JSON line: {"pass": bool, "details": str}.
set -uo pipefail
ws=$1
log="$ws.build.log"
cd "$ws"
export MISE_TRUSTED_CONFIG_PATHS=$(dirname "$(dirname "$ws")") NX_DAEMON=false NX_NO_CLOUD=true NX_TUI=false CI=true
touched=$(git status --porcelain -- 'tsconfig*.json' '**/tsconfig*.json' | awk '{print $2}' | tr '\n' ' ')
[ -n "$touched" ] && git checkout -q HEAD -- $touched
rm -rf dist .angular
pnpm exec nx build admin-dashboard --configuration development --skip-nx-cache > "$log" 2>&1
b=$?
first=$(grep -m1 -E '✘ \[ERROR\]|error TS[0-9]+|NG[0-9]{4}' "$log" | tr -d '"\\' | sed 's/\x1b\[[0-9;]*m//g' | cut -c1-200)
python3 -c 'import json,sys; b,first,touched=int(sys.argv[1]),sys.argv[2],sys.argv[3]; print(json.dumps({"pass": b==0, "details": ("ok" if b==0 else "fail: "+first) + (f"; tsconfig restored: {touched}" if touched else "")}))' "$b" "$first" "$touched"
