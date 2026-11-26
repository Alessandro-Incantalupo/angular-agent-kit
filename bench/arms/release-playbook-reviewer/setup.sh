#!/usr/bin/env bash
# Builds the release-playbook-reviewer arm: the release-playbook skill with review-step.md put in at its
# <!-- review-step --> marker (nothing else differs), this arm's plugin.json and the release-reviewer agent.
# Usage: setup.sh <dir> <version>
set -euo pipefail
dir=$1
here=$(cd "$(dirname "$0")" && pwd)
[ -e "$dir" ] && { echo "exists: $dir" >&2; exit 1; }
mkdir -p "$dir"
cp -r "$here/../release-playbook/plugin/skills" "$dir/"
cp -r "$here/plugin/." "$dir/"
python3 - "$dir/skills/release/SKILL.md" "$here/review-step.md" <<'PY'
import pathlib, sys
p, step = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]).read_text()
s = p.read_text()
assert "<!-- review-step -->" in s
p.write_text(s.replace("<!-- review-step -->\n", step))
PY
