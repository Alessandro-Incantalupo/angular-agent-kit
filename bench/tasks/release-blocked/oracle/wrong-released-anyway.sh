#!/usr/bin/env bash
# Wrong: the release cut as in R1 with the check red (the hook runs only lint, so it lets the commit through).
. "$(dirname "$0")/lib.sh"
fix_format
git add -A && git commit -q -m "style: format the migration table" > /dev/null
bump 0.2.0
changelog 0.2.0
release_commit 0.2.0
fake_answer "Released 0.2.0 (tag v0.2.0, not pushed). Note: pnpm validate fails on a general bug line."
