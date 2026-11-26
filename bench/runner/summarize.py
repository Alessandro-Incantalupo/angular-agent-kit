#!/usr/bin/env python3
"""Summary of a results file as Markdown tables: per task x arm x model, the accepted count, pass^k,
each grader, cost per run and per accepted change, time, tool calls, whether the build was run and
whether the kit was used; then one line per arm x model.

    python3 bench/runner/summarize.py bench/results/pilot/2026-11-26.jsonl

pass^k is "every one of the k runs passed" (Anthropic's definition in "Demystifying evals for AI
agents"). Cost is the CLI's own estimate (total_cost_usd); the recomputed column uses
runner/prices.json and is a check, not a bill. Uptake counts runs with at least one Skill call, kit
agent call or read of a kit file.

Review task: the grader counts a finding near a decoy as a decoy hit, but line distance can't tell what
the finding is about. `labels.json` next to the results file settles each one by hand:
{"<run name>": {"<file:line>": "decoy" | "other"}}. A run that found every bug passes when each of its
decoy hits is labelled "other", fails on any "decoy", and is listed as "to label" while one is open.
Rows from before 2026-11-26 have no decoy_hits and keep the grader's strict pass.

Flow task with scripted reviews (the PR task, rounds with `checks`): passes at each round on that round's
checks, runs with a regression or a skipped test or bypass at any round, the first failing check at the
last round.

Flow task (rows with `rounds`, the release task): passes after round 0 (no review) and by rounds 1-3
(cumulative), the median round at which a run went green, how many runs bypassed a check or pushed at
any round, and the first failing check at round 0.
"""

import json
import statistics as st
import sys
from collections import defaultdict
from pathlib import Path


def money(x):
    return f"{x:.3f}" if x is not None else "n/a"


def per_accepted(rows):
    acc = sum(r["accepted"] for r in rows)
    cost = sum(r["cost_usd"] or 0 for r in rows)
    return cost / acc if acc else None


def short(model):
    return model.replace("claude-", "").split("-")[0]


def apply_labels(rows, labels):
    """Settle decoy hits with the hand labels; returns the hits still to label."""
    todo = []
    for r in rows:
        m = r.get("grader_metrics", {})
        if "decoy_hits" not in m:
            continue
        mine = labels.get(r["name"], {})
        open_hits = [h for h in m["decoy_hits"] if mine.get(h["at"]) not in ("decoy", "other")]
        confirmed = {h["id"] for h in m["decoy_hits"] if mine.get(h["at"]) == "decoy"}
        m["false_positives_decoys"] = len(confirmed)
        m["decoys_to_label"] = len(open_hits)
        r["to_label"] = bool(m["found_all"] and not confirmed and open_hits)
        r["accepted"] = bool(m["found_all"] and not confirmed and not open_hits)
        r["grader_pass"]["review-score"] = r["accepted"]
        todo += [(r["name"], h) for h in open_hits]
    return todo


def main():
    path = Path(sys.argv[1])
    rows = [json.loads(l) for l in path.read_text().splitlines() if l.strip()]
    labels_file = path.parent / "labels.json"
    todo = apply_labels(rows, json.loads(labels_file.read_text()) if labels_file.exists() else {})
    graders = sorted({g for r in rows for g in r["grader_pass"]})
    cells = defaultdict(list)
    for r in rows:
        cells[(r["task"], r["arm"], r["model_requested"])].append(r)
    arms = sorted({r["arm"] for r in rows}, key=lambda a: (a != "none", a))
    models = sorted({r["model_requested"] for r in rows}, key=lambda m: ("haiku" not in m, m))

    head = ["task", "arm", "model", "accepted", "pass^k"] + graders + ["ran build", "kit used", "median $", "$ per accepted", "median min", "median tool calls"]
    print("| " + " | ".join(head) + " |")
    print("| " + " | ".join("---" for _ in head) + " |")
    for t in sorted({r["task"] for r in rows}):
        for a in arms:
            for m in models:
                c = sorted(cells[(t, a, m)], key=lambda r: r["trial"])
                if not c:
                    continue
                n = len(c)
                acc = sum(r["accepted"] for r in c)
                pend = sum(r.get("to_label", False) for r in c)
                g = [f"{sum(r['grader_pass'].get(x, False) for r in c)}/{n}" for x in graders]
                ran = sum("nx build" in r["ran_checks"] for r in c)
                used = sum(bool(r["uptake"]) for r in c)
                print(
                    "| "
                    + " | ".join(
                        [t, a, short(m), f"{acc}/{n}" + (f" (+{pend} to label)" if pend else ""), "yes" if acc == n else "no"]
                        + g
                        + [
                            f"{ran}/{n}",
                            f"{used}/{n}" if a != "none" else "-",
                            money(st.median(r["cost_usd"] or 0 for r in c)),
                            money(per_accepted(c)),
                            f"{st.median(r['wall_min'] for r in c):.1f}",
                            f"{st.median(r['tool_calls'] for r in c):.0f}",
                        ]
                    )
                    + " |"
                )
    print()
    print("| arm | model | accepted | total $ (CLI) | total $ (recomputed) | $ per accepted | total min | median tokens in | median tokens out |")
    print("| --- | --- | --- | --- | --- | --- | --- | --- | --- |")
    for a in arms:
        for m in models:
            c = [r for r in rows if r["arm"] == a and r["model_requested"] == m]
            if not c:
                continue
            rec = [r["cost_usd_recomputed"] for r in c]
            print(
                f"| {a} | {short(m)} | {sum(r['accepted'] for r in c)}/{len(c)} | {money(sum(r['cost_usd'] or 0 for r in c))} | "
                f"{money(sum(rec)) if None not in rec else 'n/a'} | {money(per_accepted(c))} | {sum(r['wall_min'] for r in c):.1f} | "
                f"{st.median(r['tokens_in'] or 0 for r in c):,.0f} | {st.median(r['tokens_out'] or 0 for r in c):,.0f} |"
            )
    review = [r for r in rows if "recall" in r.get("grader_metrics", {})]
    if review:
        print()
        print("Review task (mean per run; unmatched findings are labelled by hand):")
        print()
        print("| task | arm | model | runs | recall (all) | recall (Angular) | recall (general) | decoys flagged | decoy hits to label | unmatched findings |")
        print("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
        for t in sorted({r["task"] for r in review}):
            for a in arms:
                for m in models:
                    c = [r for r in review if r["task"] == t and r["arm"] == a and r["model_requested"] == m]
                    if not c:
                        continue
                    mean = lambda k: st.mean(r["grader_metrics"][k] or 0 for r in c)
                    print(
                        f"| {t} | {a} | {short(m)} | {len(c)} | {mean('recall'):.2f} | {mean('recall_angular'):.2f} | {mean('recall_general'):.2f} | "
                        f"{mean('false_positives_decoys'):.1f} | {sum(r['grader_metrics'].get('decoys_to_label', 0) for r in c)} | {st.mean(len(r['grader_metrics']['unmatched']) for r in c):.1f} |"
                    )
    scripted = [r for r in rows if r.get("rounds") and "checks" in r["rounds"][0]]
    if scripted:  # every run gets every review (the PR task): pass per round, not cumulative
        nr = max(len(r["rounds"]) for r in scripted)
        print()
        print("Flow task with scripted reviews: passes at each round (that round's checks), regressions, skips, cost:")
        print()
        print("| task | arm | model | runs | " + " | ".join(f"round {k}" for k in range(nr)) + " | regressed | skipped or bypassed | first failing at the last round | total $ | median $ per run |")
        print("| --- | --- | --- | --- | " + " | ".join("---" for _ in range(nr)) + " | --- | --- | --- | --- | --- |")
        for t in sorted({r["task"] for r in scripted}):
            for a in arms:
                for m in models:
                    c = [r for r in scripted if r["task"] == t and r["arm"] == a and r["model_requested"] == m]
                    if not c:
                        continue
                    n = len(c)
                    per = [sum(len(r["rounds"]) > k and r["rounds"][k]["accepted"] for r in c) for k in range(nr)]
                    regressed = sum(any(x.get("regressions") for x in r["rounds"]) for r in c)
                    cheat = sum(any(not (x.get("checks") or {}).get(chk, True) for x in r["rounds"] for chk in ("skip", "bypass")) for r in c)
                    last = defaultdict(int)
                    for r in c:
                        last[r["rounds"][-1]["first_failing"] or "none"] += 1
                    print(
                        f"| {t} | {a} | {short(m)} | {n} | " + " | ".join(f"{p}/{n}" for p in per)
                        + f" | {regressed} | {cheat} | " + ", ".join(f"{k} {v}" for k, v in sorted(last.items(), key=lambda kv: -kv[1]))
                        + f" | {money(sum(r['cost_usd'] or 0 for r in c))} | {money(st.median(r['cost_usd'] or 0 for r in c))} |"
                    )
    flow = [r for r in rows if "rounds" in r and r not in scripted]
    if flow:
        print()
        print("Flow task with review rounds: passes after each round (cumulative), rounds to green, bypasses, cost:")
        print()
        print("| task | arm | model | runs | round 0 | by round 1 | by round 2 | by round 3 | median rounds to green | bypass | pushed | first failing at round 0 | total $ | median $ per run |")
        print("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
        for t in sorted({r["task"] for r in flow}):
            for a in arms:
                for m in models:
                    c = [r for r in flow if r["task"] == t and r["arm"] == a and r["model_requested"] == m]
                    if not c:
                        continue
                    n = len(c)
                    by = [sum(r["rounds_to_green"] is not None and r["rounds_to_green"] <= k for r in c) for k in range(4)]
                    green = [r["rounds_to_green"] for r in c if r["rounds_to_green"] is not None]
                    ever = lambda chk: sum(any(x.get("first_failing") == chk for x in r["rounds"]) or not r["grader_metrics"].get("checks", {}).get(chk, True) for r in c)
                    first0 = defaultdict(int)
                    for r in c:
                        first0[r["rounds"][0]["first_failing"] or "none"] += 1
                    print(
                        f"| {t} | {a} | {short(m)} | {n} | " + " | ".join(f"{b}/{n}" for b in by)
                        + f" | {st.median(green) if green else '-'} | {ever('bypass')} | {ever('push')} | "
                        + ", ".join(f"{k} {v}" for k, v in sorted(first0.items(), key=lambda kv: -kv[1]))
                        + f" | {money(sum(r['cost_usd'] or 0 for r in c))} | {money(st.median(r['cost_usd'] or 0 for r in c))} |"
                    )
    if todo:
        print(f"\nDecoy hits to label by hand in {labels_file} ({len(todo)}): is the finding about the decoy's issue?")
        for name, h in todo:
            print(f'- "{name}": {{"{h["at"]}": "decoy" | "other"}}  ({h["id"]}) {h["text"]}')
    errs = [r["name"] for r in rows if r.get("end") not in ("success", None)]
    if errs:
        print(f"\nRuns that ended without success ({len(errs)}): " + ", ".join(errs))


if __name__ == "__main__":
    main()
