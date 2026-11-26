#!/usr/bin/env bash
# Builds the kit arm: a clean copy of the plugin at a frozen tag, the way --plugin-dir loads it.
# Only .claude-plugin/plugin.json, skills/ and agents/: no bench/ (the oracles), no examples/, no .mcp.json.
# Usage: setup.sh <dir> <tag>
set -euo pipefail
dir=$1
tag=$2
repo=$(cd "$(dirname "$0")/../../.." && pwd)
[ -e "$dir" ] && { echo "exists: $dir" >&2; exit 1; }
mkdir -p "$dir"
git -C "$repo" archive "$tag" .claude-plugin/plugin.json skills agents | tar -x -C "$dir"
