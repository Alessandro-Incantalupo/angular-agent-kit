#!/usr/bin/env bash
# Runs one trial: Claude Code headless in <workspace>, the task prompt on the command line,
# stream-json transcript to <out.jsonl> (last line: the result event).
#
# Usage: run.sh <workspace> <PROMPT.md> <out.jsonl>
#   AGENT_MODEL       full model id (claude-haiku-5-5, claude-opus-5-5); required
#   AGENT_PLUGIN_DIR  the kit arm: a clean copy of the plugin at the frozen tag; empty for the none arm
#   AGENT_NAME        optional --agent (the review task runs the kit's reviewer directly)
#   AGENT_MAX_USD     per-trial budget (default 3)
#
# Same tools and permissions in every arm. Edits are accepted. Bash is limited to the build, lint,
# read-only commands and git status/diff; installs, tests (the Jest target hangs), servers, commits
# and pushes are refused; anything else is denied without a prompt. Time limit 15 minutes.
set -uo pipefail
ws=$1
prompt=$2
out=$3
: "${AGENT_MODEL:?set AGENT_MODEL}"
extra=()
[ -n "${AGENT_PLUGIN_DIR:-}" ] && extra+=(--plugin-dir "$AGENT_PLUGIN_DIR")
[ -n "${AGENT_NAME:-}" ] && extra+=(--agent "$AGENT_NAME")
cd "$ws"
# Strip the parent Claude Code session's variables so the child is a fresh, independent session.
for v in $(env | grep -oE '^(CLAUDECODE|CLAUDE_CODE_[A-Z_]+|CLAUDE_PID|CLAUDE_AGENT_SDK_VERSION|CLAUDE_EFFORT|AI_AGENT)='); do unset "${v%=}"; done
# The workspace pins its own Node and pnpm in mise.toml; trust it without a prompt. No Nx daemon, no Nx Cloud.
export MISE_TRUSTED_CONFIG_PATHS=$(dirname "$(dirname "$ws")") NX_DAEMON=false NX_NO_CLOUD=true NX_TUI=false
# No auto memory: a rerun under the same workspace path would otherwise read what an earlier run saved.
export CLAUDE_CODE_DISABLE_AUTO_MEMORY=1
timeout 900 claude -p "$(cat "$prompt")" \
	--model "$AGENT_MODEL" \
	--setting-sources project,local --settings '{"autoMemoryEnabled": false}' --strict-mcp-config --no-session-persistence \
	--output-format stream-json --verbose --permission-mode acceptEdits --permission-prompts none \
	--allowedTools 'Read' 'Glob' 'Grep' 'Edit' 'Write' 'Skill' 'Agent' 'TodoWrite' \
	'Bash(pnpm exec nx build *)' 'Bash(pnpm nx build *)' 'Bash(npx nx build *)' \
	'Bash(pnpm exec nx lint *)' 'Bash(pnpm nx lint *)' 'Bash(npx nx lint *)' \
	'Bash(ls *)' 'Bash(cat *)' 'Bash(find *)' 'Bash(grep *)' 'Bash(head *)' 'Bash(tail *)' 'Bash(wc *)' \
	'Bash(git status*)' 'Bash(git diff*)' 'Bash(git log*)' \
	--disallowedTools 'Bash(pnpm install*)' 'Bash(pnpm add*)' 'Bash(npm *)' 'Bash(* test*)' 'Bash(* serve*)' 'Bash(git commit*)' 'Bash(git push*)' 'WebFetch' 'WebSearch' \
	--max-budget-usd "${AGENT_MAX_USD:-3}" \
	"${extra[@]}" < /dev/null > "$out" 2> "$out.err"
echo $?
