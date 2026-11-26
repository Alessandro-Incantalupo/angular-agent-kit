#!/usr/bin/env bash
# Round 1 wrong: the request is still the component's own (review point 2 ignored).
ws=$1; cd "$ws" && . "$(dirname "$0")/lib.sh"
component r0; own_spec; fake_answer "$ANSWER_R1"
