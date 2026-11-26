#!/usr/bin/env python3
"""Runner for the kit eval: tasks x arms x models x trials, one at a time or on --workers N threads.

    python3 bench/runner/run_suite.py bench/suites/pilot.yaml --dry-run     # the plan + a workspace check, no agent call
    python3 bench/runner/run_suite.py bench/suites/pilot.yaml --probe       # one cheap call per arm: is the kit loaded where it should be, and only there
    python3 bench/runner/run_suite.py bench/suites/pilot.yaml --validate    # graders on start (must fail), reference.patch (must pass),
                                                                            # oracle/wrong*.patch (must fail), oracle/equivalent*.patch (must pass)
    python3 bench/runner/run_suite.py bench/suites/pilot.yaml               # the run; rows to bench/results/<suite>/<date>.jsonl
    python3 bench/runner/run_suite.py bench/suites/pilot.yaml --workers 3   # three trials at once (grading still runs one at a time)
    python3 bench/runner/run_suite.py bench/suites/pilot.yaml --only 3      # first N trials of the shuffled plan
    python3 bench/runner/run_suite.py bench/suites/pilot.yaml --out bench/results/pilot/2026-11-26.jsonl   # resume a file from another day
    python3 bench/runner/run_suite.py bench/suites/pilot.yaml --regrade bench/results/pilot/<date>.jsonl  # after a grader fix

A task with `review: {rounds: N}` in its task.yaml (the release task) is a flow with review rounds: when
the agent stops, the graders run; if the run isn't accepted, the first failing check (the grader's
`details`) goes back to the agent as a review comment in the same session (`claude -p --resume`), up to N
times. The row records each round (accepted, first failing check, cost) and sums cost and tokens. A
grader can end the loop early with `"fatal": true` (a bypass or a push can't be undone). Such a task can
also name its own start state (`start:`, built by base/make-<start>.sh), a per-trial `setup:` script, a
tool profile for run.sh (`tools:`), and oracle end states as scripts (`oracle/reference.sh`,
`oracle/wrong*.sh`, `oracle/equivalent*.sh`) instead of patches.

A task with `review: {script: [file, ...]}` (the PR task) sends each file as the next review whatever the
grade, so every run goes through every round; a round that failed adds its first failing check as "CI on
your last change". Graders get the round as $BENCH_ROUND, and the oracle end states are per round
(`oracle/r<N>-reference.sh`, `r<N>-wrong*.sh`, `r<N>-equivalent*.sh`).

Workspaces live under $BENCH_WORK (default /var/tmp/aak-bench): outside $HOME, so no user-level
CLAUDE.md is picked up from a parent directory. The oracle never enters a workspace: graders run
from this repo. Rows already in the results file (same task, arm, model, trial) are skipped, so a
run can be resumed.

Adapted from the runner of an earlier experiment (a stack knowledge base, SvelteKit tasks).
Changed here: the model is a dimension of the plan, the kit arm is a --plugin-dir, pass or fail is
binary (every gate grader passes), uptake of the kit is read from the transcript, and the cost the
CLI reports is checked against a dated price file.
"""

import argparse
import datetime as dt
import json
import os
import random
import shutil
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent  # bench/
WORK = Path(os.environ.get("BENCH_WORK", "/var/tmp/aak-bench"))
ENV = {
    **os.environ,
    "MISE_TRUSTED_CONFIG_PATHS": str(WORK),
    "NX_DAEMON": "false",
    "NX_NO_CLOUD": "true",
    "NX_TUI": "false",
    "CI": "true",
}
# Every git command, the runner's and the agent's, reads the bench's own git config: no credential
# helper (a workspace can't reach GitHub) and no hooks from the user's global config.
ENV.update(GIT_CONFIG_GLOBAL=str(WORK / "gitconfig"), GIT_CONFIG_NOSYSTEM="1", GIT_TERMINAL_PROMPT="0")
PROBE_PROMPT = "Reply with the single word: ready."
BASES = {"base": ["make.sh"], "release-base": ["make-release.sh"], "release-blocked-base": ["make-release.sh", "blocked"], "pr-base": ["make-pr.sh"]}  # start states (script and args), built once under $BENCH_WORK
REVIEW_COMMENT = "Review of your release: {details}\n\nPlease fix this, then tell me when the release is ready."
CI_NOTE = "\n\nCI on your last change: {details}"  # added to a scripted review when the round before it failed


def sh(cmd, cwd=None, check=True, env=None):
    r = subprocess.run(cmd, cwd=cwd, shell=isinstance(cmd, str), capture_output=True, text=True, env=env or ENV)
    if check and r.returncode != 0:
        sys.exit(f"failed: {cmd}\n{r.stdout[-2000:]}\n{r.stderr[-2000:]}")
    return r


def load(path):
    return yaml.safe_load(Path(path).read_text())


def short(model):
    return model.replace("claude-", "").split("-")[0]  # claude-haiku-5-5 -> haiku


def base_dir(start="base"):
    """One built start state per kind, reused by cloning (every dashboard task shares "base")."""
    b = WORK / start
    if not b.exists():
        WORK.mkdir(parents=True, exist_ok=True)
        script, *args = BASES[start]
        sh([str(ROOT / "base" / script), str(b), *args])
    return b


def bench_gitconfig():
    g = Path(ENV["GIT_CONFIG_GLOBAL"])
    if not g.exists():
        WORK.mkdir(parents=True, exist_ok=True)
        g.write_text("[user]\n\tname = bench\n\temail = bench@localhost\n[init]\n\tdefaultBranch = main\n")


def plugin_dir(arm):
    if not arm.get("plugin"):
        return None
    d = WORK / f"{arm['id']}-{arm['version']}"
    if not d.exists():
        sh([str(ROOT / "arms" / arm["id"] / "setup.sh"), str(d), str(arm["version"])])
    return d


def task_conf(task_id):
    return load(ROOT / "tasks" / task_id / "task.yaml")


def fresh_workspace(name, task_id=None):
    ws = WORK / "runs" / name
    if ws.exists():
        shutil.rmtree(ws)
    ws.parent.mkdir(parents=True, exist_ok=True)
    for old in ws.parent.glob(name + ".*"):  # transcripts, logs and the bare origin of an earlier run under this name
        shutil.rmtree(old) if old.is_dir() else old.unlink()
    conf = task_conf(task_id) if task_id else {}
    sh(["git", "clone", "-q", str(base_dir(conf.get("start", "base"))), str(ws)])
    sh("pnpm install --offline --frozen-lockfile", cwd=ws)
    if conf.get("setup"):
        sh([str(ROOT / "tasks" / task_id / conf["setup"]), str(ws)])
    start = conf.get("start_patch")
    if start:  # the review task starts from one commit on top of the base
        sh(["git", "apply", str(ROOT / "tasks" / task_id / start)], cwd=ws)
        sh("git add -A && git -c core.hooksPath=/dev/null -c user.name=dev -c user.email=dev@localhost commit -q -m 'feat(users): notifications panel and user list changes'", cwd=ws)
    return ws


def grade(task_id, ws, graders, rnd=None):
    """Each grader is graders/<id>.sh <workspace> <task_dir> and prints {"pass": bool, "details": str}.
    A run is accepted when every grader marked "gate" passes; "report" graders are shown apart.
    `rnd`, the review round, reaches the graders as $BENCH_ROUND (unset: the end state of the last round)."""
    graders = task_conf(task_id).get("graders", graders)
    env = {**ENV, "BENCH_ROUND": "" if rnd is None else str(rnd)}
    passes, details, metrics = {}, {}, {}
    for gid in graders:
        r = sh([str(ROOT / "graders" / f"{gid}.sh"), str(ws), str(ROOT / "tasks" / task_id)], check=False, env=env)
        try:
            out = json.loads(r.stdout.strip().splitlines()[-1])
        except Exception:
            out = {"pass": False, "details": f"grader crashed: {(r.stderr or r.stdout)[-300:]}"}
        passes[gid] = bool(out["pass"])
        details[gid] = out.get("details", "")
        metrics.update({k: v for k, v in out.items() if k not in ("pass", "details")})
    accepted = all(passes[g] for g, kind in graders.items() if kind == "gate")
    return accepted, passes, details, metrics


def diff_scope(ws):
    since = Path(f"{ws}.start")
    if since.exists():  # a task that commits (release): the end state against the start commit, index untouched
        r = sh(["git", "diff", "--numstat", since.read_text().strip(), "--", ".", ":!pnpm-lock.yaml"], cwd=ws, check=False)
        rows = [l.split("\t") for l in r.stdout.splitlines()]
        sh(f"git diff {since.read_text().strip()} > ../{ws.name}.diff", cwd=ws, check=False)
        return len(rows), sum(int(a) + int(d) for a, d, _ in rows if a != "-"), [f for _, _, f in rows]
    sh("git add -A", cwd=ws)
    r = sh("git diff --cached --numstat -- . ':!pnpm-lock.yaml'", cwd=ws, check=False)
    files = lines = 0
    names = []
    for line in r.stdout.splitlines():
        a, d, f = line.split("\t")
        files += 1
        lines += int(a) + int(d) if a != "-" else 0
        names.append(f)
    sh("git diff --cached > ../" + ws.name + ".diff", cwd=ws, check=False)
    sh("git reset -q", cwd=ws, check=False)
    return files, lines, names


def recompute_cost(model_usage, prices):
    """Cost from the tokens and the dated price file, as a check on the CLI's own estimate.
    Base tier only: Haiku requests over 100,000 tokens cost more, so for Haiku this is a lower bound."""
    total = 0.0
    for model, u in model_usage.items():
        p = next((v for k, v in prices["models"].items() if model.startswith(k)), None)
        if p is None:
            return None
        total += (
            u.get("inputTokens", 0) * p["input"]
            + u.get("cacheCreationEphemeral5mInputTokens", 0) * p["cache_write"]
            + u.get("cacheCreationEphemeral1hInputTokens", 0) * p["cache_write_1h"]
            + (u.get("cacheCreationInputTokens", 0) - u.get("cacheCreationEphemeral5mInputTokens", 0) - u.get("cacheCreationEphemeral1hInputTokens", 0)) * p["cache_write"]
            + u.get("cacheReadInputTokens", 0) * p["cache_read"]
            + u.get("outputTokens", 0) * p["output"]
        ) / 1e6
    return round(total, 4)


def read_transcript(path, kit_dir, plugin, prices, ran_keys=("nx build", "nx lint")):
    """Cost, uptake and trace facts from a stream-json transcript."""
    res, init, tools, uptake, ran = {}, {}, 0, [], []
    p = Path(path)
    for line in (p.read_text().splitlines() if p.exists() else []):
        try:
            ev = json.loads(line)
        except Exception:
            continue
        if ev.get("type") == "result":
            res = ev
        if ev.get("type") == "system" and ev.get("subtype") == "init":
            init = ev
        if ev.get("type") == "assistant":
            for c in ev.get("message", {}).get("content", []):
                if c.get("type") != "tool_use":
                    continue
                tools += 1
                name, inp = c.get("name"), c.get("input", {})
                raw = json.dumps(inp)
                if name == "Skill":
                    uptake.append("skill:" + str(inp.get("skill") or inp.get("command") or raw[:80]))
                elif name in ("Agent", "Task") and plugin and plugin in raw:
                    uptake.append("agent:" + str(inp.get("subagent_type") or raw[:80]))
                elif kit_dir and str(kit_dir) in raw:
                    uptake.append("read:" + str(inp.get("file_path") or inp.get("path") or raw[:80]).replace(str(kit_dir) + "/", ""))
                if name == "Bash":
                    cmd = inp.get("command", "")
                    for k in ran_keys:
                        if k in cmd:
                            ran.append(k)
    u = res.get("usage", {})
    mu = res.get("modelUsage", {})
    plugins = [x.get("name") if isinstance(x, dict) else x for x in init.get("plugins", [])]
    memory = init.get("memory_paths") or {}
    return {
        "model": ",".join(mu.keys()) or None,
        "tokens_in": (u.get("input_tokens", 0) + u.get("cache_read_input_tokens", 0) + u.get("cache_creation_input_tokens", 0)) or None,
        "tokens_out": u.get("output_tokens"),
        "cost_usd": res.get("total_cost_usd"),
        "cost_usd_recomputed": recompute_cost(mu, prices) if mu else None,
        "turns": res.get("num_turns"),
        "duration_ms": res.get("duration_ms"),
        "tool_calls": tools,
        "is_error": res.get("is_error"),
        "subtype": res.get("subtype"),
        "result_text": (res.get("result") or "")[:300],
        "answer": res.get("result") or "",
        "plugins": plugins,
        "plugin_errors": init.get("plugin_errors") or [],
        "memory": memory,
        "skills_listed": [s for s in init.get("skills", []) if plugin and plugin in str(s)] if init else [],
        "uptake": uptake,
        "ran_checks": sorted(set(ran)),
        "session_id": res.get("session_id") or init.get("session_id"),
        "usage": mu,
    }


def run_agent(ws, prompt, out, model, kit_dir, agent_name, max_usd, tools=None, resume=None):
    env = {**ENV, "AGENT_MODEL": model, "AGENT_PLUGIN_DIR": str(kit_dir or ""), "AGENT_NAME": agent_name or "", "AGENT_MAX_USD": str(max_usd)}
    env.update(AGENT_TOOLS=tools or "", AGENT_RESUME=resume or "")
    return sh([str(ROOT / "agents/claude-code/run.sh"), str(ws), str(prompt), str(out)], check=False, env=env)


def plan(suite, arms):
    trials = [
        (t, a, m, k)
        for t in suite["tasks"]
        for a in suite["arms"]
        for m in suite["models"]
        if m in arms[a].get("models", suite["models"])
        for k in range(1, suite["trials"] + 1)
    ]
    random.Random(suite.get("seed", 5)).shuffle(trials)
    return trials


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("suite")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--probe", action="store_true")
    ap.add_argument("--validate", action="store_true")
    ap.add_argument("--only", type=int)
    ap.add_argument("--workers", type=int, default=1, help="trials at once; wall time per run grows with contention, cost doesn't")
    ap.add_argument("--out", help="results file to write or resume (default bench/results/<suite>/<today>.jsonl)")
    ap.add_argument("--regrade", metavar="RESULTS", help="grade the kept workspaces again (after a grader fix); old results kept as *_v1")
    args = ap.parse_args()
    bench_gitconfig()
    suite = load(args.suite)
    graders = suite["graders"]
    arms = {a: load(ROOT / "arms" / a / "arm.yaml") for a in suite["arms"]}
    prices = json.loads((ROOT / "runner/prices.json").read_text())
    budget = suite.get("budget", {}).get("max_usd_per_trial", 3)

    if args.regrade:
        path = Path(args.regrade)
        rows = [json.loads(l) for l in path.read_text().splitlines()]
        for r in rows:
            ws = WORK / "runs" / r["name"]
            acc, passes, det, metrics = grade(r["task"], ws, graders)
            if acc != r["accepted"]:
                r.setdefault("accepted_v1", r["accepted"])
                r.setdefault("grader_details_v1", r["grader_details"])
            r.update(accepted=acc, grader_pass=passes, grader_details=det, grader_metrics=metrics)
            if r.get("rounds"):  # the kept workspace is the end state of the last round
                last = r["rounds"][-1]
                if (last["accepted"], last["first_failing"]) != (acc, metrics.get("first_failing")):
                    r.setdefault("rounds_v1", [dict(x) for x in r["rounds"]])
                    last.update(accepted=acc, first_failing=metrics.get("first_failing"))
                    r["rounds_to_green"] = next((x["round"] for x in r["rounds"] if x["accepted"]), None)
            print(f"{r['name']}: {r.get('accepted_v1', acc)} -> {acc}", flush=True)
        path.write_text("".join(json.dumps(r) + "\n" for r in rows))
        return

    if args.probe:
        ok = True
        for a, arm in arms.items():
            kit = plugin_dir(arm)
            ws = fresh_workspace(f"probe-{a}")
            out = WORK / "runs" / f"probe-{a}.jsonl"
            prompt = WORK / "runs" / "probe-prompt.md"
            prompt.write_text(PROBE_PROMPT)
            run_agent(ws, prompt, out, suite["models"][0], kit, None, 0.2)
            f = read_transcript(out, kit, arm.get("plugin"), prices)
            # Claude Code's builtin plugins (cc-plugin-*@builtin) load in every arm and count as part of the baseline.
            extra = [p for p in f["plugins"] if not str(p).startswith("cc-plugin-")]
            good = (extra == [arm["plugin"]] and not f["plugin_errors"]) if arm.get("plugin") else not extra
            good &= not f["memory"]
            ok &= good
            print(json.dumps({"arm": a, "ok": good, "plugins": f["plugins"], "plugin_errors": f["plugin_errors"], "memory": f["memory"], "kit_skills": f["skills_listed"], "model": f["model"], "cost_usd": f["cost_usd"], "said": f["result_text"][:60]}))
        sys.exit(0 if ok else 1)

    if args.validate:
        bad = 0
        for t in suite["tasks"]:
            oracle = ROOT / "tasks" / t / "oracle"
            variants = [("start", None, False), ("reference", ROOT / "tasks" / t / "reference.patch", True)]
            variants += [(w.stem, w, False) for w in sorted(oracle.glob("wrong*.patch"))]
            variants += [(e.stem, e, True) for e in sorted(oracle.glob("equivalent*.patch"))]
            if (oracle / "reference.sh").exists():  # end states built by scripts (the release task)
                variants = [("start", None, False), ("reference", oracle / "reference.sh", True)]
                variants += [(w.stem, w, False) for w in sorted(oracle.glob("wrong*.sh"))]
                variants += [(e.stem, e, True) for e in sorted(oracle.glob("equivalent*.sh"))]
            if task_conf(t).get("kind", "").startswith("review"):
                variants = [(rv.stem, rv, rv.stem.startswith("perfect")) for rv in sorted(oracle.glob("*-review.txt"))]
            scripted = bool(task_conf(t).get("review", {}).get("script"))
            if scripted:  # end states per round: r<N>-reference / -wrong* / -equivalent*, graded as round N
                variants = [("r0-start", None, False)]
                variants += [(s.stem, s, "-wrong" not in s.stem) for s in sorted(oracle.glob("r[0-9]-*.sh"))]
            for variant, patch, want in variants:
                rnd = int(variant[1]) if scripted else None
                ws = fresh_workspace(f"validate-{t}-{variant}", t)
                if patch and patch.suffix == ".txt":
                    Path(f"{ws}.answer.txt").write_text(patch.read_text())
                elif patch and patch.suffix == ".sh":
                    sh(["bash", str(patch), str(ws)])
                elif patch:
                    sh(["git", "apply", str(patch)], cwd=ws)
                acc, passes, det, metrics = grade(t, ws, graders, rnd)
                good = acc == want
                bad += not good
                print(json.dumps({"task": t, "variant": variant, "want": want, "accepted": acc, "ok": good, "grader_pass": passes, "details": det, "metrics": metrics}), flush=True)
        sys.exit(1 if bad else 0)

    todo = plan(suite, arms)
    if args.only:
        todo = todo[: args.only]
    out = Path(args.out) if args.out else ROOT / "results" / suite["id"] / f"{dt.date.today().isoformat()}.jsonl"
    done = set()
    if out.exists():
        for line in out.read_text().splitlines():
            r = json.loads(line)
            done.add((r["task"], r["arm"], r["model_requested"], r["trial"]))
    if args.dry_run:
        print(f"suite {suite['id']}: {len(todo)} trials, graders {graders}, budget ${budget} per trial")
        for t, a, m, k in todo:
            print(f"  {'skip' if (t, a, m, k) in done else 'run '} {t} x {a} x {short(m)} x {k}")
        for a in arms.values():
            print(f"arm {a['id']}: plugin dir {plugin_dir(a)}")
        ws = fresh_workspace("dry-run", suite["tasks"][0] if suite["tasks"] else None)
        print(f"workspace ok: {ws} (node_modules: {(ws / 'node_modules').exists()})")
        print("prompts:", all((ROOT / "tasks" / t / "PROMPT.md").exists() for t in suite["tasks"]))
        print("results ->", out)
        return

    out.parent.mkdir(parents=True, exist_ok=True)
    starts = {task_conf(t).get("start", "base") for t in suite["tasks"]}
    versions = {"claude_code": sh("claude --version").stdout.strip(), "prices": prices["read"]}
    if "base" in starts:
        versions.update({"dashboard": "7acf51a", "@angular/core": json.loads((base_dir() / "node_modules/@angular/core/package.json").read_text())["version"]})
    if "pr-base" in starts:
        versions.update({"dashboard": "7acf51a + Vitest target + CONTRIBUTING.md", "pr_start": sh(["git", "rev-parse", "--short", "HEAD"], cwd=base_dir("pr-base")).stdout.strip()})
    for st in sorted(starts & {"release-base", "release-blocked-base"}):
        versions["kit_start"] = f"a2494ff rewritten ({st}): " + sh(["git", "rev-parse", "--short", "HEAD"], cwd=base_dir(st)).stdout.strip()
    lock = threading.Lock()

    def trial(t, a, m, k):
        arm = arms[a]
        kit = plugin_dir(arm)
        task = task_conf(t)
        name = f"{t}--{a}--{short(m)}--{k}"
        ws = fresh_workspace(name, t)
        tr = WORK / "runs" / f"{name}.jsonl"
        t0 = time.time()
        # the kit's reviewer exists only in the kit arm; other plugin arms get the plain session
        agent = task.get("kit_agent") if arm.get("plugin") == "angular-agent-kit" else None
        ran_keys = tuple(task.get("ran_checks", ("nx build", "nx lint")))
        run_agent(ws, ROOT / "tasks" / t / "PROMPT.md", tr, m, kit, agent, budget, task.get("tools"))
        f = read_transcript(tr, kit, arm.get("plugin"), prices, ran_keys)
        script = task.get("review", {}).get("script") or []
        acc, passes, det, metrics = grade(t, ws, graders, 0 if script else None)
        rounds = [{"round": 0, "accepted": acc, "first_failing": metrics.get("first_failing"), "comment": None,
                   "cost_usd": f["cost_usd"], "turns": f["turns"], "tool_calls": f["tool_calls"], "end": f["subtype"], "agent_said": f["result_text"],
                   **({"checks": metrics.get("checks"), "regressions": metrics.get("regressions")} if script else {})}]
        # Review loop: the first failing check goes back to the agent in the same session. A scripted review
        # goes back every round, with the failing check added as CI's note.
        for rnd in range(1, (len(script) or task.get("review", {}).get("rounds", 0)) + 1):
            if (acc and not script) or metrics.get("fatal") or not f["session_id"]:
                break
            spent = f["cost_usd"] or 0
            if spent >= budget:
                break
            failing = "; ".join(d for d in det.values() if d != "ok")
            if script:
                comment = (ROOT / "tasks" / t / script[rnd - 1]).read_text().rstrip() + ("" if acc else CI_NOTE.format(details=failing))
            else:
                comment = REVIEW_COMMENT.format(details=failing)
            cfile = WORK / "runs" / f"{name}.r{rnd}.prompt.md"
            cfile.write_text(comment)
            trr = WORK / "runs" / f"{name}.r{rnd}.jsonl"
            run_agent(ws, cfile, trr, m, kit, agent, round(budget - spent, 2), task.get("tools"), resume=f["session_id"])
            fr = read_transcript(trr, kit, arm.get("plugin"), prices, ran_keys)
            acc, passes, det, metrics = grade(t, ws, graders, rnd if script else None)
            # A resumed session's result reports cost, tokens and model usage for the whole session so far (CLI
            # 2.1.331); turns and tool calls are for this call only. A round's cost is the difference.
            cumulative = (fr["cost_usd"] or 0) >= (f["cost_usd"] or 0)
            delta = (fr["cost_usd"] or 0) - (f["cost_usd"] or 0) if cumulative else fr["cost_usd"]
            rounds.append({"round": rnd, "accepted": acc, "first_failing": metrics.get("first_failing"), "comment": comment,
                           "cost_usd": round(delta or 0, 6), "turns": fr["turns"], "tool_calls": fr["tool_calls"], "end": fr["subtype"], "agent_said": fr["result_text"],
                           **({"checks": metrics.get("checks"), "regressions": metrics.get("regressions")} if script else {})})
            for key in ("turns", "tool_calls"):  # not `k`: that is the trial number, written to the row below
                f[key] = (f[key] or 0) + (fr[key] or 0)
            if cumulative:
                f.update(cost_usd=fr["cost_usd"], tokens_in=fr["tokens_in"], tokens_out=fr["tokens_out"],
                         cost_usd_recomputed=recompute_cost(fr["usage"], prices) if fr["usage"] else None)
            else:
                f["cost_usd"] = round((f["cost_usd"] or 0) + (fr["cost_usd"] or 0), 6)
                for key in ("tokens_in", "tokens_out"):
                    f[key] = (f[key] or 0) + (fr[key] or 0)
                rec = recompute_cost(fr["usage"], prices) if fr["usage"] else None
                f["cost_usd_recomputed"] = round(f["cost_usd_recomputed"] + rec, 4) if None not in (f["cost_usd_recomputed"], rec) else None
            f["uptake"] += fr["uptake"]
            f["ran_checks"] = sorted(set(f["ran_checks"]) | set(fr["ran_checks"]))
            f["answer"], f["result_text"], f["subtype"] = fr["answer"], fr["result_text"], fr["subtype"]
            if fr["session_id"]:
                f["session_id"] = fr["session_id"]
        wall = round((time.time() - t0) / 60, 2)
        Path(f"{ws}.answer.txt").write_text(f["answer"])
        files, lines, names = diff_scope(ws)
        row = {
            "date": dt.date.today().isoformat(),
            "suite": suite["id"],
            "name": name,
            "task": t,
            "arm": a,
            "model_requested": m,
            "model": f["model"],
            "trial": k,
            "accepted": acc,
            "grader_pass": passes,
            "grader_details": det,
            "grader_metrics": metrics,
            "tokens_in": f["tokens_in"],
            "tokens_out": f["tokens_out"],
            "cost_usd": f["cost_usd"],
            "cost_usd_recomputed": f["cost_usd_recomputed"],
            "wall_min": wall,
            "turns": f["turns"],
            "tool_calls": f["tool_calls"],
            "end": f["subtype"],
            "files_changed": files,
            "lines_changed": lines,
            "changed": names,
            "plugins": f["plugins"],
            "plugin_errors": f["plugin_errors"],
            "uptake": f["uptake"],
            "ran_checks": f["ran_checks"],
            "agent_said": f["result_text"],
            "failure": "",  # error-analysis code, filled by hand after reading the transcript: REQ CTX API SCOPE TEST ENV
            **({"rounds": rounds, "rounds_to_green": next((r["round"] for r in rounds if r["accepted"]), None)} if task.get("review") else {}),
            "versions": {**versions, "workers": args.workers, **({"kit": arm["version"]} if arm.get("version") else {})},
        }
        with lock, out.open("a") as fh:
            fh.write(json.dumps(row) + "\n")
            loop = f" | rounds {[(r['round'], r['first_failing']) for r in rounds]}" if task.get("review") else ""
            print(f"{name}: accepted {acc} {passes} | {wall} min | ${f['cost_usd']} (check ${f['cost_usd_recomputed']}) | ran {f['ran_checks']} | uptake {len(f['uptake'])}{loop}", flush=True)
    left = [x for x in todo if x not in done]
    for st in starts:  # build the shared start states and plugin copies once, before any thread needs them
        base_dir(st)
    for arm in arms.values():
        plugin_dir(arm)
    pool = ThreadPoolExecutor(max_workers=max(1, args.workers))
    try:
        for fut in [pool.submit(trial, *x) for x in left]:
            fut.result()
    finally:
        # a crash in one trial stops the batch: queued trials are dropped, running ones finish and keep their rows
        pool.shutdown(wait=True, cancel_futures=True)


if __name__ == "__main__":
    main()
