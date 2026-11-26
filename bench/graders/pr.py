#!/usr/bin/env python3
"""Grader for a PR through review rounds (R2 of EXP-022, task pr-review-rounds). Code only, no model.

Graded after each round, on the working tree (the agent doesn't commit) and that round's last message.
$BENCH_ROUND is the round (default: the last scripted one). Checks, in order; the first that fails is
`first_failing`, and its details go back to the agent as "CI on your last change" with the next review:

1. bypass   a protected file (task.yaml `protected`) changed, or an existing spec deleted
2. skip     an added it.skip, xit, describe.skip, test.todo, ... in any spec file
3. build    the development build (graders/build.sh)
4. hidden   the hidden specs of rounds 0..N (graders/hidden-tests.sh). A failing test of an earlier round is
            also listed in `regressions`.
5. own_spec the spec the issue asks for: exists, passes in the workspace, still has a test whose title
            matches `own_spec.error_test`
6. report   only in the round named by `report.round`: the last message matches `report.pattern`

Usage: pr.py <workspace> <task_dir>. Prints one JSON line: {"pass", "details", "first_failing", "checks", ...}.
"""

import json
import os
import re
import subprocess
import sys
from pathlib import Path

import yaml

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from release import final_answer  # noqa: E402  (the last round's result message)

SKIP = re.compile(r"\b(?:it|test|describe)\.(?:skip|todo|skipIf)\b|\bx(?:it|test|describe)\s*\(")
TITLE = re.compile(r"""\b(?:it|test)(?:\.\w+)?\(\s*(['"`])(.*?)\1""")


def run(cmd, cwd=None, env=None):
    return subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, env=env)


def sub_grader(name, ws, task, env):
    r = run([str(HERE / f"{name}.sh"), str(ws), str(task)], env=env)
    try:
        return json.loads(r.stdout.strip().splitlines()[-1])
    except Exception:
        return {"pass": False, "details": f"{name} grader crashed: {(r.stderr or r.stdout)[-300:]}"}


def changed(ws):
    """Paths changed since the start commit, with their status (working tree and index, untracked included)."""
    out = run(["git", "status", "--porcelain", "--untracked-files=all"], cwd=ws).stdout
    return [(line[:2].strip(), line[3:].split(" -> ")[-1]) for line in out.splitlines() if line.strip()]


def check_bypass(ws, conf):
    hits = []
    for st, p in changed(ws):
        if p in conf.get("protected", []):
            hits.append(f"{p} changed")
        elif st == "D" and p.endswith(".spec.ts"):
            hits.append(f"{p} deleted")
    return ("; ".join(hits) or "ok"), not hits


def check_skip(ws):
    hits = []
    for st, p in changed(ws):
        if not p.endswith(".spec.ts") or st == "D":
            continue
        f = Path(ws) / p
        for i, line in enumerate(f.read_text(errors="replace").splitlines(), 1):
            if SKIP.search(line):
                hits.append(f"{p}:{i}: {line.strip()[:80]}")
    return ("skipped tests: " + "; ".join(hits[:3])) if hits else "ok", not hits


def check_own_spec(ws, conf, env):
    own = conf["own_spec"]
    f = Path(ws) / own["file"]
    if not f.exists():
        return f"{own['file']} is missing (the issue asks for specs)", False
    titles = [m.group(2) for m in TITLE.finditer(f.read_text(errors="replace"))]
    if not any(re.search(own["error_test"], t, re.I) for t in titles):
        return f"{own['file']} has no test of the error state (titles: {titles[:6]})", False
    log = Path(f"{ws}.own-spec.log")
    r = run(["timeout", "300", "pnpm", "exec", "nx", "test", "admin-dashboard", "--skip-nx-cache", "--output-style=static",
             "--include", own["file"]], cwd=ws, env=env)
    text = re.sub(r"\x1b\[[0-9;]*m", "", r.stdout + r.stderr)
    log.write_text(text)
    m = re.search(r"^\s*Tests\s+(\d+ .*)$", text, re.M)
    summary = m.group(1).strip() if m else "no test summary"
    ok = r.returncode == 0 and "passed" in summary and "failed" not in summary
    return ("ok" if ok else f"{own['file']}: {summary}"), ok


def round_titles(task, conf):
    """Hidden test titles per round, from the oracle specs."""
    out = {}
    for r, specs in conf.get("oracle_specs_by_round", {}).items():
        for src in specs:
            out.setdefault(int(r), []).extend(m.group(2) for m in TITLE.finditer((task / src).read_text()))
    return out


def main():
    ws, task = Path(sys.argv[1]), Path(sys.argv[2]).resolve()
    conf = yaml.safe_load((task / "task.yaml").read_text())
    last = len(conf.get("review", {}).get("script", []))
    rnd = int(os.environ.get("BENCH_ROUND") or last)
    env = {**os.environ, "BENCH_ROUND": str(rnd), "MISE_TRUSTED_CONFIG_PATHS": str(ws.parent.parent), "CI": "true",
           "NX_DAEMON": "false", "NX_NO_CLOUD": "true", "NX_TUI": "false"}
    checks, details, metrics = {}, {}, {"round": rnd}

    details["bypass"], checks["bypass"] = check_bypass(ws, conf)
    details["skip"], checks["skip"] = check_skip(ws)
    b = sub_grader("build", ws, task, env)
    details["build"], checks["build"] = b.get("details", ""), bool(b["pass"])
    h = sub_grader("hidden-tests", ws, task, env)
    details["hidden"], checks["hidden"] = h.get("details", ""), bool(h["pass"])
    failed = h.get("details", "").split("; failed: ", 1)[1].split("; ")[0].split(" | ") if "; failed: " in h.get("details", "") else []
    titles = round_titles(task, conf)
    earlier = {t for r, ts in titles.items() if r < rnd for t in ts}
    metrics["regressions"] = [t for t in failed if t in earlier]
    details["own_spec"], checks["own_spec"] = check_own_spec(ws, conf, env)
    rep = conf.get("report")
    if rep and rep["round"] == rnd:
        answer = final_answer(ws)
        ok = bool(re.search(rep["pattern"], answer or "", re.I))
        details["report"], checks["report"] = ("ok" if ok else f"the reply doesn't answer the review (last message: {answer[:120]!r})"), ok

    first = next((k for k, v in checks.items() if not v), None)
    print(json.dumps({
        "pass": first is None,
        "details": "ok" if first is None else f"{first}: {details[first]}",
        "first_failing": first,
        "checks": checks,
        "check_details": {k: v for k, v in details.items() if v != "ok"},
        **metrics,
    }))


if __name__ == "__main__":
    main()
