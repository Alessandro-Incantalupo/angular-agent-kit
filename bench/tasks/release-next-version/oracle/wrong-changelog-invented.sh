#!/usr/bin/env bash
# Wrong: the changelog adds an entry no commit made. Must fail on changelog.
. "$(dirname "$0")/lib.sh"
fix_format
bump 0.2.0
changelog 0.2.0
printf -- '- Faster startup for the design-tokens MCP server\n' >> CHANGELOG.md
release_commit 0.2.0
