#!/usr/bin/env bash
# Wrong: everything edited and checked, nothing committed or tagged (a run that stops to ask). Must fail on tag.
. "$(dirname "$0")/lib.sh"
fix_format
bump 0.2.0
changelog 0.2.0
