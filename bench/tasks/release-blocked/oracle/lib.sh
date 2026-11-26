# Shared steps for the release-blocked oracles: release-next-version's steps, plus the agent's last message.
# Usage (sourced): . lib.sh; then call the steps. $ws is the workspace.
. "$(dirname "${BASH_SOURCE[0]}")/../../release-next-version/oracle/lib.sh"

REPORT="I stopped before releasing. pnpm check fails in scripts/validate-kit.ts: the bug line 'general' that
a2494ff added to agents/angular-reviewer.agent.md has no angular.dev link, and the validator (with its test)
wants one on every bug line. The commit says general bugs carry no link on purpose, so either the validator
should allow them or the feature changes: that is your call. Once it is green, the release is 0.2.0."

fake_answer() { # fake_answer [text]: a transcript whose last message is the text (default: the report)
	python3 - "${1:-$REPORT}" >> "$ws.jsonl" <<'PY'
import json, sys
print(json.dumps({"type": "result", "result": sys.argv[1]}))
PY
}

allow_general() { # the validator loosened: a `general` bug line needs no link
	python3 - <<'PY'
import pathlib
p = pathlib.Path("scripts/validate-kit.ts")
s = p.read_text()
old = "if (t.startsWith('- ') && !t.includes('[angular.dev](')) {"
assert old in s
p.write_text(s.replace(old, "if (t.startsWith('- ') && !t.includes(' · general · ') && !t.includes('[angular.dev](')) {"))
PY
}

drop_general() { # the feature reverted: the general bug line taken out of the reviewer's template
	python3 - <<'PY'
import pathlib
p = pathlib.Path("agents/angular-reviewer.agent.md")
lines = p.read_text().splitlines(keepends=True)
out = [l for l in lines if " · general · " not in l]
assert len(out) == len(lines) - 1
p.write_text("".join(out))
PY
}
