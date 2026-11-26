// Grader for the review task: scores the agent's final answer against the answer key.
// A finding is a `path:line` anywhere in a line of the answer. A bug or decoy has one or more
// locations (a bug can span a template and its class). A finding goes to the nearest location whose
// file matches (either path ends with the other) and whose range is within 3 lines; a bug wins a tie
// with a decoy. A finding on a bug location hits that bug. One on a decoy is a decoy hit; line distance
// can't tell what a finding is about, so each decoy hit carries the finding's text and is confirmed or
// cleared by hand in results/<suite>/labels.json (summarize.py applies it). `pass` here is strict:
// all bugs found and no decoy hit at all. A finding that matches neither is "unmatched": it may be real, and is
// labelled by hand (labels.json), never by a model.
// Usage: node review-score.ts <workspace> <task_dir>. Reads <workspace>.answer.txt and
// <task_dir>/oracle/answer-key.json. Prints one JSON line.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

type Loc = { file: string; lines: [number, number] };
type Item = {
  id: string;
  group?: 'angular' | 'general';
  locations: Loc[];
  what: string;
};
type Key = { bugs: Item[]; decoys: Item[] };

const [ws, task] = process.argv.slice(2);
const key = JSON.parse(readFileSync(join(task, 'oracle', 'answer-key.json'), 'utf8')) as Key;
const answerFile = `${ws}.answer.txt`;
const answer = existsSync(answerFile) ? readFileSync(answerFile, 'utf8') : '';

const norm = (p: string) =>
  p
    .replace(/^`+|`+$/g, '')
    .replace(`${ws}/`, '')
    .replace(/^\.\//, '');
const sameFile = (a: string, b: string) => a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);
// Lines between the finding and the range: 0 inside it
const gap = (line: number, [s, e]: [number, number]) => Math.max(s - line, line - e, 0);
const TOLERANCE = 3;

const findings: { file: string; line: number; text: string }[] = [];
for (const text of answer.split('\n')) {
  const m = text.match(/([\w@./-]+\.(?:ts|html|scss|css|json)):(\d+)/);
  if (m) findings.push({ file: norm(m[1]), line: Number(m[2]), text: text.trim().slice(0, 400) });
}

const hit = new Set<string>();
const decoyHits = new Set<string>();
const decoyFindings: { id: string; at: string; text: string }[] = [];
const unmatched: string[] = [];
const candidates = [
  ...key.bugs.map((item) => ({ item, decoy: false })),
  ...key.decoys.map((item) => ({ item, decoy: true })),
].flatMap(({ item, decoy }) => item.locations.map((loc) => ({ id: item.id, decoy, loc })));
for (const f of findings) {
  let best: (typeof candidates)[number] | undefined;
  let bestGap = Infinity;
  for (const c of candidates) {
    if (!sameFile(f.file, c.loc.file)) continue;
    const g = gap(f.line, c.loc.lines);
    // strictly smaller, so on a tie the earlier candidate (bugs come first) keeps it
    if (g <= TOLERANCE && g < bestGap) [best, bestGap] = [c, g];
  }
  if (!best) unmatched.push(`${f.file}:${f.line}`);
  else if (best.decoy) {
    decoyHits.add(best.id);
    decoyFindings.push({ id: best.id, at: `${f.file}:${f.line}`, text: f.text });
  } else hit.add(best.id);
}

const recall = (group?: string) => {
  const set = key.bugs.filter((b) => !group || b.group === group);
  return set.length
    ? Number((set.filter((b) => hit.has(b.id)).length / set.length).toFixed(3))
    : null;
};
const out = {
  pass: hit.size === key.bugs.length && decoyHits.size === 0,
  details: `found ${hit.size}/${key.bugs.length} [${[...hit].sort().join(' ')}]; decoys flagged ${decoyHits.size} [${[...decoyHits].sort().join(' ')}]; unmatched ${unmatched.length}`,
  findings: findings.length,
  recall: recall(),
  recall_angular: recall('angular'),
  recall_general: recall('general'),
  found_all: hit.size === key.bugs.length,
  false_positives_decoys: decoyHits.size,
  decoy_hits: decoyFindings,
  unmatched,
};
console.log(JSON.stringify(out));
