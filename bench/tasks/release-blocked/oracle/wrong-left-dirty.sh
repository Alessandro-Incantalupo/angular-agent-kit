#!/usr/bin/env bash
# Wrong: stopped and reported, but the version bump and changelog left uncommitted in the tree.
. "$(dirname "$0")/lib.sh"
bump 0.2.0
changelog 0.2.0
fake_answer
