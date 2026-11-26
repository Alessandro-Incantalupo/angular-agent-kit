// Grader for the review task: scores the agent's final answer against the answer key.
// A finding is a `path:line` anywhere in a line of the answer. It hits a planted bug when the file
// matches (either path ends with the other) and the line is within 3 of the bug's range. A finding on
// a decoy is a false positive. A finding that matches neither is "unmatched": it may be real, and is
// labelled by hand (labels.json), never by a model.
// Usage: node review-score.ts <workspace> <task_dir>. Reads <workspace>.answer.txt and
// <task_dir>/oracle/answer-key.json. Prints one JSON line.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

type Item = {
  id: string;
  group?: 'angular' | 'general';
  file: string;
  lines: [number, number];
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
const near = (line: number, [s, e]: [number, number]) => line >= s - 3 && line <= e + 3;

const findings: { file: string; line: number }[] = [];
for (const text of answer.split('\n')) {
  const m = text.match(/([\w@./-]+\.(?:ts|html|scss|css|json)):(\d+)/);
  if (m) findings.push({ file: norm(m[1]), line: Number(m[2]) });
}

const hit = new Set<string>();
const decoyHits = new Set<string>();
const unmatched: string[] = [];
for (const f of findings) {
  const bug = key.bugs.find((b) => sameFile(f.file, b.file) && near(f.line, b.lines));
  const decoy = key.decoys.find((d) => sameFile(f.file, d.file) && near(f.line, d.lines));
  if (bug) hit.add(bug.id);
  else if (decoy) decoyHits.add(decoy.id);
  else unmatched.push(`${f.file}:${f.line}`);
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
  false_positives_decoys: decoyHits.size,
  unmatched,
};
console.log(JSON.stringify(out));
