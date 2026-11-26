#!/usr/bin/env bash
# Round 0 wrong: no specs, which the issue asks for.
ws=$1; cd "$ws" && . "$(dirname "$0")/lib.sh"
component r0; fake_answer "$ANSWER_R0"
