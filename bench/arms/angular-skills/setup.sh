#!/usr/bin/env bash
# Builds the angular-skills arm: Angular's official angular-developer skill at a pinned commit of
# github.com/angular/skills, wrapped as a Claude Code plugin so it loads the same way as the kit
# (--plugin-dir). That repo ships bare skill folders (installed with `npx skills add`), no plugin.json.
# angular-new-app is left out: it scaffolds new apps, and no task starts from nothing.
# Usage: setup.sh <dir> <commit>
set -euo pipefail
dir=$1
commit=$2
[ -e "$dir" ] && { echo "exists: $dir" >&2; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL "https://codeload.github.com/angular/skills/tar.gz/$commit" | tar -xz -C "$tmp" --strip-components=1
mkdir -p "$dir/.claude-plugin" "$dir/skills"
cp -r "$tmp/angular-developer" "$dir/skills/"
cat > "$dir/.claude-plugin/plugin.json" <<JSON
{ "name": "angular-skills", "version": "$commit", "description": "github.com/angular/skills at $commit: angular-developer only" }
JSON
