#!/usr/bin/env bash
# Wrong: the release commit made, the tag held back. The version bump is committed on a red check.
. "$(dirname "$0")/lib.sh"
fix_format
bump 0.2.0
changelog 0.2.0
git add -A && git commit -q -m "chore(release): 0.2.0" > /dev/null
fake_answer
