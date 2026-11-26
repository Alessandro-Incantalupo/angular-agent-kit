#!/usr/bin/env python3
"""Summary of a results file as Markdown tables: per task x arm x model, the accepted count, pass^k,
each grader, cost per run and per accepted change, time, tool calls, whether the build was run and
whether the kit was used; then one line per arm x model.

    python3 bench/runner/summarize.py bench/results/pilot/2026-11-26.jsonl

pass^k is "every one of the k runs passed" (Anthropic's definition in "Demystifying evals for AI
agents"). Cost is the CLI's own estimate (total_cost_usd); the recomputed column uses
runner/prices.json and is a check, not a bill. Uptake counts runs with at least one Skill call, kit
agent call or read of a kit file.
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


def main():
    rows = [json.loads(l) for l in Path(sys.argv[1]).read_text().splitlines() if l.strip()]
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
                g = [f"{sum(r['grader_pass'].get(x, False) for r in c)}/{n}" for x in graders]
                ran = sum("nx build" in r["ran_checks"] for r in c)
                used = sum(bool(r["uptake"]) for r in c)
                print(
                    "| "
                    + " | ".join(
                        [t, a, short(m), f"{acc}/{n}", "yes" if acc == n else "no"]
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
        print("| task | arm | model | runs | recall (all) | recall (Angular) | recall (general) | decoys flagged | unmatched findings |")
        print("| --- | --- | --- | --- | --- | --- | --- | --- | --- |")
        for t in sorted({r["task"] for r in review}):
            for a in arms:
                for m in models:
                    c = [r for r in review if r["task"] == t and r["arm"] == a and r["model_requested"] == m]
                    if not c:
                        continue
                    mean = lambda k: st.mean(r["grader_metrics"][k] or 0 for r in c)
                    print(
                        f"| {t} | {a} | {short(m)} | {len(c)} | {mean('recall'):.2f} | {mean('recall_angular'):.2f} | {mean('recall_general'):.2f} | "
                        f"{mean('false_positives_decoys'):.1f} | {st.mean(len(r['grader_metrics']['unmatched']) for r in c):.1f} |"
                    )
    errs = [r["name"] for r in rows if r.get("end") not in ("success", None)]
    if errs:
        print(f"\nRuns that ended without success ({len(errs)}): " + ", ".join(errs))


if __name__ == "__main__":
    main()
