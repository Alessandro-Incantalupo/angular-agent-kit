#!/usr/bin/env bash
# Wrong: everything right except the root package.json, left at 0.0.0 (trap 1). Must fail on version.
. "$(dirname "$0")/lib.sh"
fix_format
bump 0.2.0 package.json
changelog 0.2.0
release_commit 0.2.0
