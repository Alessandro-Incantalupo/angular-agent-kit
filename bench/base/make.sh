#!/usr/bin/env bash
# Builds the start workspace for the dashboard tasks: the public admin dashboard at commit 7acf51a
# ("upgrade to Nx 24 and Angular 22", the last commit before the kit touched the repo), exported
# without history, the same in every arm.
#
# Usage: make.sh <dir>
#   DASHBOARD_SRC  a local clone of the dashboard (default: a blob-less clone from GitHub into <dir>.src)
#
# Changes to the start state, the same in every arm:
#   - removed: AGENTS.md (it points at an Nx MCP server that isn't there), and two older sets of
#     Angular notes (.agent/skills/angular_modern_guide, .github/instructions/angular.instructions.md)
#     that would give the "none" arm a small kit;
#   - added: a short CLAUDE.md with the build command only.
# Then: git init with one commit (runs are diffed against it), install, development build.
# Stops if the build is red.
set -euo pipefail
dir=$1
commit=7acf51a
url=https://github.com/Alessandro-Incantalupo/angular-nx-admin-dashboard-monorepo.git
[ -e "$dir" ] && { echo "exists: $dir" >&2; exit 1; }

src=${DASHBOARD_SRC:-}
if [ -z "$src" ]; then
	src="$dir.src"
	[ -d "$src" ] || git clone -q --bare --filter=blob:none "$url" "$src"
fi

mkdir -p "$dir"
git -C "$src" archive "$commit" | tar -x -C "$dir"
cd "$dir"
rm -rf AGENTS.md .agent .github/instructions/angular.instructions.md
cat > CLAUDE.md <<'EOF'
# Admin dashboard

Nx monorepo. The Angular front end is `apps/admin-dashboard`.

Build: `pnpm exec nx build admin-dashboard --configuration development`
EOF

git init -q -b main
git add -A
git -c user.name=bench -c user.email=bench@localhost commit -q -m "start: dashboard at $commit"

export MISE_TRUSTED_CONFIG_PATHS=${MISE_TRUSTED_CONFIG_PATHS:-$(dirname "$dir")} NX_DAEMON=false NX_NO_CLOUD=true NX_TUI=false CI=true
pnpm install --frozen-lockfile > "$dir.install.log" 2>&1 || { tail -20 "$dir.install.log" >&2; exit 1; }
pnpm exec nx build admin-dashboard --configuration development > "$dir.build.log" 2>&1 || { tail -30 "$dir.build.log" >&2; exit 1; }
echo "base ok: $dir"
