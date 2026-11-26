#!/usr/bin/env python3
"""Paired summary of a results file: per task and arm, accepted count, pass^k, cost, time, checks run, KB uptake,
and whether the first write of the trap's file was already right (diagnosis: did the fix come from knowledge or from a check?).

    python3 scripts/summarize.py results/sk3-traps/2026-11-24.jsonl [--notes <name>=<task>,...]

Uptake of the relevant note is read from the transcripts kept next to the rows
(<results dir>/<date>/transcripts/<task>--<arm>--<k>.jsonl.gz) when they exist.
"""

import gzip
import json
import statistics as st
import sys
from collections import defaultdict
from pathlib import Path

NOTE = {  # the KB note each task was built from
    "sk3-hook-header": "gotcha-handle-type-moved-to-kit-hooks",
    "sk3-param-matcher": "gotcha-params-single-file",
    "sk3-sitemap-prerender": "gotcha-server-routes-not-prerendered",
}


FIRST_OK = {  # is the first write of the trap's file already right? (diagnosis from the transcript, not a grade)
    "sk3-hook-header": (lambda fp: "hooks.server" in fp, lambda body: "@sveltejs/kit/hooks" in body),
    "sk3-param-matcher": (lambda fp: "/src/params" in fp, lambda body: "defineParams" in body),
    "sk3-sitemap-prerender": (lambda fp: "sitemap" in fp and fp.endswith(("+server.ts", "+server.js")), lambda body: "prerender" in body),
}


def first_write_ok(tr_path, task):
    if not tr_path.exists() or task not in FIRST_OK:
        return None
    is_file, ok = FIRST_OK[task]
    for line in gzip.open(tr_path, "rt"):
        ev = json.loads(line)
        if ev.get("type") != "assistant":
            continue
        for c in ev["message"].get("content", []):
            if c.get("type") == "tool_use" and c["name"] in ("Write", "Edit") and is_file(c["input"].get("file_path", "")):
                return ok(c["input"].get("content") or c["input"].get("new_string") or "")
    return False


def opened_note(tr_path, note):
    if not tr_path.exists():
        return None
    text = gzip.open(tr_path, "rt").read()
    for line in text.splitlines():
        ev = json.loads(line)
        if ev.get("type") != "assistant":
            continue
        for c in ev["message"].get("content", []):
            if c.get("type") == "tool_use" and note in json.dumps(c.get("input", {})):
                return True
    return False


def main():
    path = Path(sys.argv[1])
    rows = [json.loads(l) for l in path.read_text().splitlines()]
    trdir = path.parent / path.stem / "transcripts"
    cells = defaultdict(list)
    for r in rows:
        r["first_ok"] = first_write_ok(trdir / f"{r['task']}--{r['arm']}--{r['trial']}.jsonl.gz", r["task"])
        r["note_opened"] = opened_note(trdir / f"{r['task']}--{r['arm']}--{r['trial']}.jsonl.gz", NOTE.get(r["task"], "~"))
        cells[(r["task"], r["arm"])].append(r)
    arms = sorted({r["arm"] for r in rows}, key=lambda a: (a != "plain", a))
    print("| task | arm | accepted | pass^k | check+build ok | oracle ok | first write right | ran check/build | opened the note | median $ | median min | median tool calls |")
    print("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
    for t in sorted({r["task"] for r in rows}):
        for a in arms:
            c = sorted(cells[(t, a)], key=lambda r: r["trial"])
            n = len(c)
            acc = sum(r["accepted"] for r in c)
            cb = sum(r["grader_scores"]["check-build"] == 1 for r in c)
            orc = sum(r["grader_scores"]["oracle-script"] == 1 for r in c)
            ran = sum(bool(r["ran_checks"]) for r in c)
            notes = [r["note_opened"] for r in c]
            note = f"{sum(bool(x) for x in notes)}/{n}" if None not in notes else "n/a"
            fw = [r["first_ok"] for r in c]
            first = f"{sum(bool(x) for x in fw)}/{n}" if None not in fw else "n/a"
            print(
                f"| {t} | {a} | {acc}/{n} | {'yes' if acc == n else 'no'} | {cb}/{n} | {orc}/{n} | {first} | {ran}/{n} | {note} | "
                f"{st.median(r['cost_usd'] or 0 for r in c):.3f} | {st.median(r['wall_min'] for r in c):.1f} | {st.median(r['tool_calls'] for r in c):.0f} |"
            )
    print()
    print("| arm | accepted | total $ | total min | median tokens in | median tokens out |")
    print("| --- | --- | --- | --- | --- | --- |")
    for a in arms:
        c = [r for r in rows if r["arm"] == a]
        print(
            f"| {a} | {sum(r['accepted'] for r in c)}/{len(c)} | {sum(r['cost_usd'] or 0 for r in c):.3f} | {sum(r['wall_min'] for r in c):.1f} | "
            f"{st.median(r['tokens_in'] or 0 for r in c):,.0f} | {st.median(r['tokens_out'] or 0 for r in c):,.0f} |"
        )


if __name__ == "__main__":
    main()
