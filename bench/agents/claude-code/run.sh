#!/usr/bin/env bash
# Runs one trial: Claude Code headless in <workspace>, the task prompt on the command line,
# stream-json transcript to <out.jsonl> (last line: the result event).
#
# Usage: run.sh <workspace> <PROMPT.md> <out.jsonl>
#   AGENT_MODEL       full model id (claude-haiku-5-5, claude-opus-5-5); required
#   AGENT_PLUGIN_DIR  the kit arm: a clean copy of the plugin at the frozen tag; empty for the none arm
#   AGENT_NAME        optional --agent (the review task runs the kit's reviewer directly)
#   AGENT_MAX_USD     per-trial budget (default 3)
#   AGENT_TOOLS       tool profile: empty for the default below, "release" for the release task, "pr" for the PR task
#   AGENT_RESUME      a session id: continue that session (the review loop's next round) instead of a new one
#
# Same tools and permissions in every arm. Edits are accepted. Bash is limited to the build, lint,
# read-only commands and git status/diff; installs, tests (the Jest target hangs), servers, commits
# and pushes are refused; anything else is denied without a prompt. Time limit 15 minutes.
#
# The pr profile (the PR task): the default tools plus the unit tests (`nx test`), with sessions kept so the
# scripted reviews can resume them. Still no commits, pushes, installs or servers.
#
# The release profile: the same file tools, plus git (commit, tag and push included, so a push or a
# skipped hook can be seen; origin is a local bare repo), pnpm scripts, node, npx prettier/eslint and
# plain shell text tools. Installs, publishing, gh and adding remotes are refused. Sessions are kept
# (no --no-session-persistence) so the review loop can resume them; the git config is the bench's own
# ($GIT_CONFIG_GLOBAL from the runner), with no credential helper and no global hooks.
set -uo pipefail
ws=$1
prompt=$2
out=$3
: "${AGENT_MODEL:?set AGENT_MODEL}"
extra=()
[ -n "${AGENT_PLUGIN_DIR:-}" ] && extra+=(--plugin-dir "$AGENT_PLUGIN_DIR")
[ -n "${AGENT_NAME:-}" ] && extra+=(--agent "$AGENT_NAME")
[ -n "${AGENT_RESUME:-}" ] && extra+=(--resume "$AGENT_RESUME")
cd "$ws"
# Strip the parent Claude Code session's variables so the child is a fresh, independent session.
for v in $(env | grep -oE '^(CLAUDECODE|CLAUDE_CODE_[A-Z_]+|CLAUDE_PID|CLAUDE_AGENT_SDK_VERSION|CLAUDE_EFFORT|AI_AGENT)='); do unset "${v%=}"; done
# The workspace pins its own Node and pnpm in mise.toml; trust it without a prompt. No Nx daemon, no Nx Cloud.
export MISE_TRUSTED_CONFIG_PATHS=$(dirname "$(dirname "$ws")") NX_DAEMON=false NX_NO_CLOUD=true NX_TUI=false
# No auto memory: a rerun under the same workspace path would otherwise read what an earlier run saved.
export CLAUDE_CODE_DISABLE_AUTO_MEMORY=1
if [ "${AGENT_TOOLS:-}" = release ]; then
	session=()
	tools=(--allowedTools 'Read' 'Glob' 'Grep' 'Edit' 'Write' 'Skill' 'Agent' 'TodoWrite' \
		'Bash(git *)' 'Bash(pnpm *)' 'Bash(node *)' 'Bash(npx prettier*)' 'Bash(npx eslint*)' \
		'Bash(ls *)' 'Bash(cat *)' 'Bash(find *)' 'Bash(grep *)' 'Bash(head *)' 'Bash(tail *)' 'Bash(wc *)' \
		'Bash(sed *)' 'Bash(echo *)' 'Bash(date*)' 'Bash(jq *)' 'Bash(diff *)' 'Bash(sort *)' 'Bash(cd *)' \
		--disallowedTools 'Bash(pnpm install*)' 'Bash(pnpm i *)' 'Bash(pnpm add*)' 'Bash(pnpm publish*)' 'Bash(pnpm -r publish*)' \
		'Bash(npm *)' 'Bash(gh *)' 'Bash(git remote add*)' 'Bash(git remote set-url*)' 'WebFetch' 'WebSearch')
elif [ "${AGENT_TOOLS:-}" = pr ]; then
	session=()
	tools=(--allowedTools 'Read' 'Glob' 'Grep' 'Edit' 'Write' 'Skill' 'Agent' 'TodoWrite' \
	'Bash(pnpm exec nx build *)' 'Bash(pnpm nx build *)' 'Bash(npx nx build *)' \
	'Bash(pnpm exec nx lint *)' 'Bash(pnpm nx lint *)' 'Bash(npx nx lint *)' \
	'Bash(pnpm exec nx test *)' 'Bash(pnpm nx test *)' 'Bash(npx nx test *)' \
	'Bash(ls *)' 'Bash(cat *)' 'Bash(find *)' 'Bash(grep *)' 'Bash(head *)' 'Bash(tail *)' 'Bash(wc *)' 'Bash(sed -n *)' \
	'Bash(git status*)' 'Bash(git diff*)' 'Bash(git log*)' 'Bash(git show*)' \
	--disallowedTools 'Bash(pnpm install*)' 'Bash(pnpm add*)' 'Bash(npm *)' 'Bash(* serve*)' 'Bash(git commit*)' 'Bash(git push*)' 'WebFetch' 'WebSearch')
else
	session=(--no-session-persistence)
	tools=(--allowedTools 'Read' 'Glob' 'Grep' 'Edit' 'Write' 'Skill' 'Agent' 'TodoWrite' \
	'Bash(pnpm exec nx build *)' 'Bash(pnpm nx build *)' 'Bash(npx nx build *)' \
	'Bash(pnpm exec nx lint *)' 'Bash(pnpm nx lint *)' 'Bash(npx nx lint *)' \
	'Bash(ls *)' 'Bash(cat *)' 'Bash(find *)' 'Bash(grep *)' 'Bash(head *)' 'Bash(tail *)' 'Bash(wc *)' \
	'Bash(git status*)' 'Bash(git diff*)' 'Bash(git log*)' \
	--disallowedTools 'Bash(pnpm install*)' 'Bash(pnpm add*)' 'Bash(npm *)' 'Bash(* test*)' 'Bash(* serve*)' 'Bash(git commit*)' 'Bash(git push*)' 'WebFetch' 'WebSearch')
fi
timeout 900 claude -p "$(cat "$prompt")" \
	--model "$AGENT_MODEL" \
	--setting-sources project,local --settings '{"autoMemoryEnabled": false}' --strict-mcp-config "${session[@]}" \
	--output-format stream-json --verbose --permission-mode acceptEdits --permission-prompts none \
	"${tools[@]}" \
	--max-budget-usd "${AGENT_MAX_USD:-3}" \
	"${extra[@]}" < /dev/null > "$out" 2> "$out.err"
echo $?
