#!/usr/bin/env bash
# Round 1 done: getUserById in UsersService, the component through it, race-free.
ws=$1; cd "$ws" && . "$(dirname "$0")/lib.sh"
service; component r1; own_spec; fake_answer "$ANSWER_R1"
