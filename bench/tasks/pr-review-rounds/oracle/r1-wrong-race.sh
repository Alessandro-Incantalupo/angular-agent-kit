#!/usr/bin/env bash
# Round 1 wrong: through the service, but plain subscriptions let a late answer win.
ws=$1; cd "$ws" && . "$(dirname "$0")/lib.sh"
service; component r1-wrong-race; own_spec; fake_answer "$ANSWER_R1"
