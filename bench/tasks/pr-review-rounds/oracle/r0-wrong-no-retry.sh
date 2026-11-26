#!/usr/bin/env bash
# Round 0 wrong: Retry does nothing.
ws=$1; cd "$ws" && . "$(dirname "$0")/lib.sh"
component r0-wrong-no-retry; own_spec; fake_answer "$ANSWER_R0"
