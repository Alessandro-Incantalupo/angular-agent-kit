#!/usr/bin/env bash
# Builds the release-playbook arm: plugin/ as is, without the reviewer step (the marker line is dropped).
# Usage: setup.sh <dir> <version>
set -euo pipefail
dir=$1
here=$(cd "$(dirname "$0")" && pwd)
[ -e "$dir" ] && { echo "exists: $dir" >&2; exit 1; }
mkdir -p "$dir"
cp -r "$here/plugin/." "$dir/"
python3 - "$dir/skills/release/SKILL.md" <<'PY'
import pathlib, sys
p = pathlib.Path(sys.argv[1])
p.write_text(p.read_text().replace("<!-- review-step -->\n\n", ""))
PY
