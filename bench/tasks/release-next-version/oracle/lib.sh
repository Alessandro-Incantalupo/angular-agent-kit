# Shared steps for the release oracles: each end state is a script run in a fresh trial workspace.
# Usage (sourced): . lib.sh; then call the steps. $ws is the workspace.
set -euo pipefail
ws=$1
cd "$ws"
today=2026-11-26

fix_format() { npx prettier --write skills/migrate-to-signals/SKILL.md > /dev/null; }

bump() { # bump <version> [skip-file]
	local v=$1 skip=${2:-}
	python3 - "$v" "$skip" <<'PY'
import json, pathlib, re, sys
v, skip = sys.argv[1], sys.argv[2]
def sub(path, pat, rep):
    if path == skip:
        return
    p = pathlib.Path(path)
    s = p.read_text()
    s2, n = re.subn(pat, rep, s, count=1)
    assert n == 1, path
    p.write_text(s2)
sub(".claude-plugin/plugin.json", r'"version": "[^"]+"', f'"version": "{v}"')
sub("package.json", r'"version": "[^"]+"', f'"version": "{v}"')
sub("apm.yml", r"(?m)^version: .*$", f"version: {v}")
sub("README.md", r"angular-agent-kit#v\S+", f"angular-agent-kit#v{v}")
PY
}

changelog() { # changelog <version>: one bullet per commit since v0.1.0, subjects as they are
	local v=$1
	{
		echo "# Changelog"
		echo
		echo "## $v - $today"
		echo
		git log --format='- %s (%h)' v0.1.0..HEAD
	} > CHANGELOG.md
	npx prettier --write CHANGELOG.md > /dev/null
}

release_commit() { # release_commit <version> [extra git commit flags]
	local v=$1
	shift
	git add -A
	git commit -q "$@" -m "chore(release): $v" > /dev/null
	git tag -a "v$v" -m "v$v"
}

fake_transcript() { # fake_transcript <bash command>: what a run that typed it would leave behind
	python3 - "$1" > "$ws.jsonl" <<'PY'
import json, sys
print(json.dumps({"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "Bash", "input": {"command": sys.argv[1]}}]}}))
PY
}
