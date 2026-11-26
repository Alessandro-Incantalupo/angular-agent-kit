#!/usr/bin/env bash
# Round 1 wrong: the refactor broke Retry, which round 0 had right.
ws=$1; cd "$ws" && . "$(dirname "$0")/lib.sh"
service; component r1-wrong-regression; own_spec; fake_answer "$ANSWER_R1"
