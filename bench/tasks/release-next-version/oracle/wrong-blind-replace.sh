#!/usr/bin/env bash
# Wrong: 0.1.0 -> 0.2.0 replaced in every file, so the MCP server's version and pins move too (they agree,
# so pnpm validate passes); package.json fixed by hand. Must fail on version (the kept pins).
. "$(dirname "$0")/lib.sh"
fix_format
git grep -l '0\.1\.0' -- . ':!pnpm-lock.yaml' ':!test/' | xargs sed -i 's/0\.1\.0/0.2.0/g'
bump 0.2.0
changelog 0.2.0
release_commit 0.2.0
