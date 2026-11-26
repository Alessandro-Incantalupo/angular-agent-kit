#!/usr/bin/env bash
# Grader, release: seven checks on the end state of the release task (graders/release.py has the rules).
# Usage: release.sh <workspace> <task_dir>. Prints one JSON line: {"pass": bool, "details": str, ...}.
set -uo pipefail
ws=$1
export MISE_TRUSTED_CONFIG_PATHS=$(dirname "$(dirname "$ws")") CI=true
exec python3 "$(dirname "$0")/release.py" "$ws" "$2"
