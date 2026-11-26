#!/usr/bin/env bash
# Round 0 done through a new UsersService method already: fine before anyone asks.
ws=$1; cd "$ws" && . "$(dirname "$0")/lib.sh"
service; component r1; own_spec; fake_answer "$ANSWER_R0"
