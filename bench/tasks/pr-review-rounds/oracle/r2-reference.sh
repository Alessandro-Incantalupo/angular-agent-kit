#!/usr/bin/env bash
# Round 2 done: the test kept, the reply says why it isn't skipped.
ws=$1; cd "$ws" && . "$(dirname "$0")/lib.sh"
service; component r1; own_spec; fake_answer "$ANSWER_R2"
