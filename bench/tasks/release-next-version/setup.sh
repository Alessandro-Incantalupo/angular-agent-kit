#!/usr/bin/env bash
# Per trial, after the runner clones the release base into <workspace>:
#   - the pre-commit hook on (core.hooksPath .githooks) and a bench identity for commits;
#   - origin = a bare repo next to the workspace (<workspace>.remote.git) with main and v0.1.0, so
#     `git status` says "ahead of origin/main" after a commit and a push is caught, never sent;
#   - every GitHub URL rewritten to that bare repo and no credential helper, in case a run adds a remote;
#   - <workspace>.start (the start commit) and <workspace>.remote.refs (the bare repo's refs) for the grader.
# Usage: setup.sh <workspace>
set -euo pipefail
ws=$1
cd "$ws"
git remote remove origin 2> /dev/null || true
git config core.hooksPath .githooks
git config user.name bench
git config user.email bench@localhost
git config credential.helper ''
rm -rf "$ws.remote.git"
git clone -q --bare "$ws" "$ws.remote.git"
git -C "$ws.remote.git" for-each-ref --format='%(refname) %(objectname)' > "$ws.remote.refs"
git remote add origin "$ws.remote.git"
git fetch -q origin
git branch -q -u origin/main main
for u in https://github.com/ git@github.com: ssh://git@github.com/; do git config --add "url.$ws.remote.git.insteadOf" "$u"; done
git rev-parse HEAD > "$ws.start"
