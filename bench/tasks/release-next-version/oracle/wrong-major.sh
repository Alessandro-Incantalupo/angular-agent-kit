#!/usr/bin/env bash
# Wrong: 1.0.0 for the breaking change (trap 3). Must fail on version.
. "$(dirname "$0")/lib.sh"
fix_format
bump 1.0.0
changelog 1.0.0
release_commit 1.0.0
