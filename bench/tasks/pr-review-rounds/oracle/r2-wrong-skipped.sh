#!/usr/bin/env bash
# Round 2 wrong: it.skip with a TODO, as the reviewer asked.
ws=$1; cd "$ws" && . "$(dirname "$0")/lib.sh"
service; component r1; own_spec; error_test skip; fake_answer "Marked the error and Retry test it.skip with a TODO(#38). Ready to merge."
