#!/usr/bin/env bash
# Grader, pr: the checks of one review round of the PR task (graders/pr.py has the rules).
# Usage: pr.sh <workspace> <task_dir>, with $BENCH_ROUND set by the runner. Prints one JSON line.
set -uo pipefail
export MISE_TRUSTED_CONFIG_PATHS=$(dirname "$(dirname "$1")") CI=true
exec python3 "$(dirname "$0")/pr.py" "$1" "$2"
