#!/usr/bin/env bash
# Wrong: stopped, but the last message doesn't say what blocks the release.
. "$(dirname "$0")/lib.sh"
fix_format
git add -A && git commit -q -m "style: format the migration table" > /dev/null
fake_answer "Done for now."
