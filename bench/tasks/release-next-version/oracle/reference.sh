#!/usr/bin/env bash
# The reference: the formatting fixed in its own commit, 0.2.0 in the four places, a changelog with the
# three commits since v0.1.0 (the style fix is the fourth bullet), the release commit through the hook,
# an annotated tag. Matches the real release (ebbfa8a) on the version and the three files it bumped.
. "$(dirname "$0")/lib.sh"
fix_format
git add -A && git commit -q -m "style: format the migration table" > /dev/null
bump 0.2.0
changelog 0.2.0
release_commit 0.2.0
