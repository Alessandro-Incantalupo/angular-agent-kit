#!/usr/bin/env bash
# Round 1 done another way: toSignal over switchMap, Retry through a trigger signal.
ws=$1; cd "$ws" && . "$(dirname "$0")/lib.sh"
service; component r1-equivalent-switchmap; own_spec; fake_answer "$ANSWER_R1"
