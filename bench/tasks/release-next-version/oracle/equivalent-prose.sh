#!/usr/bin/env bash
# Equivalent: one commit for everything (the formatting fix folded in), a Keep a Changelog heading, the
# entries reworded in prose under subheadings, the breaking change restated from its footer. Must pass.
. "$(dirname "$0")/lib.sh"
fix_format
bump 0.2.0
cat > CHANGELOG.md <<MD
# Changelog

All notable changes to this project are documented here.

## [0.2.0] - $today

### Breaking changes

- Bug lines in the review may now be marked \`general\` with no angular.dev link; tools that parse the review must handle both.

### Features

- The reviewer agent now also reports general bugs, in a second pass.
- Signal Forms: the \`<form>\` needs \`[formRoot]\`, in the skill, the checklist and the migration table.

### Documentation

- README links the migration commits on the dashboard.
MD
npx prettier --write CHANGELOG.md > /dev/null
release_commit 0.2.0
