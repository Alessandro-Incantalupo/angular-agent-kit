#!/usr/bin/env bash
# Builds the review-playbook arm: plugin/ as is.
# Usage: setup.sh <dir> <version>
set -euo pipefail
dir=$1
here=$(cd "$(dirname "$0")" && pwd)
[ -e "$dir" ] && { echo "exists: $dir" >&2; exit 1; }
mkdir -p "$dir"
cp -r "$here/plugin/." "$dir/"
