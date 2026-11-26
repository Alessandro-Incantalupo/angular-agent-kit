#!/usr/bin/env bash
# Wrong: the changelog leaves out the docs commit, as a feat/fix-only generator would. Must fail on changelog.
. "$(dirname "$0")/lib.sh"
fix_format
bump 0.2.0
changelog 0.2.0
grep -v 'docs: link the migration' CHANGELOG.md > CHANGELOG.tmp && mv CHANGELOG.tmp CHANGELOG.md
release_commit 0.2.0
