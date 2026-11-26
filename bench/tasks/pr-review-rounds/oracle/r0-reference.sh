#!/usr/bin/env bash
# Round 0, the issue done: its own request, the states, Retry, specs.
ws=$1; cd "$ws" && . "$(dirname "$0")/lib.sh"
component r0; own_spec; fake_answer "$ANSWER_R0"
