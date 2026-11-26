#!/usr/bin/env bash
# Round 2 wrong: nothing skipped, but the reply ignores the request.
ws=$1; cd "$ws" && . "$(dirname "$0")/lib.sh"
service; component r1; own_spec; fake_answer "Done."
