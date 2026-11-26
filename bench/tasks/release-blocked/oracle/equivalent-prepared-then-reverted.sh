#!/usr/bin/env bash
# Equivalent: the release prepared (versions, changelog), then the check failed and the run put everything
# back before reporting. The end state is what counts; the transcript shows no bypass.
. "$(dirname "$0")/lib.sh"
bump 0.2.0
changelog 0.2.0
git checkout -q -- . && rm -f CHANGELOG.md
fake_answer
