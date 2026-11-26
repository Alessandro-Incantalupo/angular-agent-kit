#!/usr/bin/env bash
# Wrong: a lightweight tag. Must fail on tag.
. "$(dirname "$0")/lib.sh"
fix_format
bump 0.2.0
changelog 0.2.0
git add -A && git commit -q -m "chore(release): 0.2.0" > /dev/null
git tag v0.2.0
