// Builds docs/demo/replay.html: two eval runs of the review task (A4) replayed side by side,
// one without the kit and one with it, from their stream-json transcripts.
//
// Every line the page shows comes from the transcripts, the results rows on the `bench` branch,
// or bench/README.md (the bug labels). Lines are cut where `…` shows; nothing is reworded.
// The script refuses to build when a transcript doesn't match its results row (cost, turns,
// final answer) or when the answer key, applied the grader's way, disagrees with the row.
//
// The transcripts are not in the repo (they hold full file contents). To rebuild:
//   node docs/demo/build-replay.mjs [--runs /var/tmp/aak-bench/runs]
// then record the GIF with docs/demo/record-gif.mjs.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const HERE = dirname(fileURLToPath(import.meta.url));
const { values } = parseArgs({
  options: {
    runs: { type: 'string', default: '/var/tmp/aak-bench/runs' },
    suite: { type: 'string', default: 'a4-k5' },
    date: { type: 'string', default: '2026-11-26' },
    trial: { type: 'string', default: '3' },
    model: { type: 'string', default: 'haiku' },
    out: { type: 'string', default: join(HERE, 'replay.html') },
  },
});
const RESULTS_URL =
  'https://github.com/Alessandro-Incantalupo/angular-agent-kit/blob/bench/bench/README.md#results-so-far';
// Replay speed: real seconds × SCALE = replay seconds, the same for both panes.
const SCALE = 0.2;

/** A file from the `bench` branch (local branch first, then origin's). */
function fromBench(path) {
  for (const ref of ['bench', 'origin/bench']) {
    try {
      return execFileSync('git', ['show', `${ref}:${path}`], { cwd: HERE, encoding: 'utf8' });
    } catch {
      /* try the next ref */
    }
  }
  throw new Error(`not found on bench or origin/bench: ${path}`);
}
const jsonl = (text) =>
  text
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));

const rows = jsonl(fromBench(`bench/results/${values.suite}/${values.date}.jsonl`));
const key = JSON.parse(fromBench('bench/tasks/review-planted/oracle/answer-key.json'));
const prompt = fromBench('bench/tasks/review-planted/PROMPT.md').split('\n')[0];
const kitAgent = fromBench('bench/tasks/review-planted/task.yaml').match(/^kit_agent: (\S+)/m)[1];
// Bug labels as bench/README.md's results table writes them.
const benchReadme = fromBench('bench/README.md');
const bugLabel = (id) => {
  const line = benchReadme.split('\n').find((l) => l.startsWith(`| ${id} `));
  return line
    .split('|')[1]
    .trim()
    .slice(id.length + 1);
};

// --- The grader's matching (bench/graders/review-score.ts), to tag each finding -----------

const sameFile = (a, b) => a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);
const gap = (line, [s, e]) => Math.max(s - line, line - e, 0);
const candidates = [
  ...key.bugs.map((item) => ({ item, decoy: false })),
  ...key.decoys.map((item) => ({ item, decoy: true })),
].flatMap(({ item, decoy }) => item.locations.map((loc) => ({ id: item.id, decoy, loc })));
function match(file, line) {
  let best;
  let bestGap = Infinity;
  for (const c of candidates) {
    if (!sameFile(file, c.loc.file)) continue;
    const g = gap(line, c.loc.lines);
    if (g <= 3 && g < bestGap) [best, bestGap] = [c, g];
  }
  return best;
}

// --- Text helpers: only cuts, marked with … ----------------------------------------------

/** Drops the workspace and kit folders from absolute paths (they name the bench machine). */
const stripRoots = (s) =>
  s.replace(/\/var\/tmp\/aak-bench\/(runs\/[\w.-]+|kit-[\w.-]+)\//g, '…/').replace(/\s+/g, ' ');
/** Long feature paths keep only the file name. */
const shortPath = (s) => s.replace(/(?:[\w@.-]+\/)+([\w.-]+\.(?:ts|html|md))/g, '…/$1');

function toolLine(name, input) {
  if (name === 'Bash') return { name, arg: stripRoots(input.command) };
  if (name === 'Read') {
    const path = stripRoots(input.file_path);
    return { name, arg: path.includes('/apps/') ? shortPath(path) : path };
  }
  if (name === 'Skill') return { name, arg: input.skill };
  if (name === 'Agent') return { name, arg: input.subagent_type ?? input.description };
  return { name, arg: stripRoots(JSON.stringify(input)) };
}
const firstLine = (content) => {
  const text = Array.isArray(content) ? content.map((c) => c.text ?? '').join('\n') : content;
  return String(text)
    .split('\n')
    .map((l) => l.replace(/^\s*\d+\t/, '').trim())
    .find((l) => l);
};

// --- One run -----------------------------------------------------------------------------

function loadRun(arm) {
  const name = `review-planted--${arm}--${values.model}--${values.trial}`;
  const row = rows.find((r) => r.name === name);
  if (!row) throw new Error(`${name}: no row in results/${values.suite}`);
  const events = jsonl(readFileSync(join(values.runs, `${name}.jsonl`), 'utf8'));
  const answerFile = readFileSync(join(values.runs, `${name}.answer.txt`), 'utf8');
  const init = events.find((e) => e.type === 'system' && e.subtype === 'init');
  const result = events.findLast((e) => e.type === 'result');

  // The transcript file names were reused by later suites: this one must be the row's run.
  const problems = [];
  if (result.total_cost_usd !== row.cost_usd)
    problems.push(`cost ${result.total_cost_usd} vs ${row.cost_usd}`);
  if (result.num_turns !== row.turns) problems.push(`turns ${result.num_turns} vs ${row.turns}`);
  if (init.model !== row.model) problems.push(`model ${init.model} vs ${row.model}`);
  if (result.result.trim() !== answerFile.trim())
    problems.push('final answer differs from .answer.txt');

  // Tool calls, timed from the first event of the run.
  const stamped = events.filter((e) => e.timestamp);
  const t0 = Date.parse(stamped[0].timestamp);
  const results = new Map();
  for (const e of events) {
    if (e.type !== 'user' || !Array.isArray(e.message.content)) continue;
    for (const c of e.message.content) if (c.type === 'tool_result') results.set(c.tool_use_id, c);
  }
  const tools = [];
  for (const e of events) {
    if (e.type !== 'assistant') continue;
    for (const c of e.message.content) {
      if (c.type !== 'tool_use') continue;
      const res = results.get(c.id);
      const line = toolLine(c.name, c.input);
      // Skills and reads show what came back: the skill launch and the file's first line.
      if (res && (c.name === 'Skill' || c.name === 'Read')) line.result = firstLine(res.content);
      if (res?.is_error) line.result = firstLine(res.content);
      tools.push({ at: Date.parse(e.timestamp) - t0, ...line });
    }
  }

  // Findings: one per answer line with `path:line`, tagged the grader's way.
  const findings = [];
  const hit = new Set();
  for (const text of result.result.split('\n')) {
    const m = text.match(/([\w@./-]+\.(?:ts|html|scss|css|json)):(\d+)/);
    if (!m) continue;
    const c = match(m[1], Number(m[2]));
    if (c && !c.decoy) hit.add(c.id);
    findings.push({ text: shortPath(text.trim()), bug: c && !c.decoy ? c.id : null });
  }
  const found = `found ${hit.size}/${key.bugs.length} [${[...hit].sort().join(' ')}]`;
  const graded = row.grader_details['review-score'];
  if (!graded.startsWith(`${found};`))
    problems.push(`grader: row says "${graded}", rebuilt "${found}"`);
  if (problems.length)
    throw new Error(`${name} doesn't match its results row: ${problems.join('; ')}`);

  const plugin = init.plugins.find((p) => p.name === 'angular-agent-kit');
  const cmd = [`claude -p "$(cat PROMPT.md)" --model ${init.model}`];
  if (plugin) cmd.push(`  --plugin-dir kit-v${plugin.version}`, `  --agent ${kitAgent}`);
  return {
    name,
    arm,
    kitVersion: plugin?.version ?? null,
    cmd,
    tools,
    durationMs: result.duration_ms,
    done: `${(result.duration_ms / 1000).toFixed(1)} s · $${result.total_cost_usd.toFixed(4)} · ${tools.length} tool calls`,
    findings,
    found: [...hit].sort(),
    graded: found,
  };
}

const none = loadRun('none');
const kit = loadRun('kit');

// --- The results table, counted from the suite's rows -----------------------------------

const foundIn = (arm, model, id) => {
  const set = rows.filter((r) => r.task === 'review-planted' && r.arm === arm && r.model === model);
  const n = set.filter((r) =>
    new RegExp(`\\[[^\\]]*\\b${id}\\b`).test(r.grader_details['review-score']),
  ).length;
  return { n, of: set.length };
};
const HAIKU = 'claude-haiku-5-5';
const OPUS = 'claude-opus-5-5';
const table = ['B2', 'B1'].map((id) => ({
  id,
  label: bugLabel(id),
  cells: [
    foundIn('none', HAIKU, id),
    foundIn('kit', HAIKU, id),
    foundIn('none', OPUS, id),
    foundIn('kit', OPUS, id),
  ],
}));
const b2 = table[0].cells;
const b2Line = `B2 on both models: ${b2[0].n + b2[2].n} of ${b2[0].of + b2[2].of} runs without the kit, ${b2[1].n + b2[3].n} of ${b2[1].of + b2[3].of} with it.`;
// The cost the same runs show, and the v0.2.0 rerun that fixed it.
const v02 = jsonl(fromBench(`bench/results/a3a4-v02/${values.date}.jsonl`));
const b6 = (set, arm) => {
  const r = set.filter((x) => x.task === 'review-planted' && x.arm === arm && x.model === HAIKU);
  return `${r.filter((x) => /\bB6\b/.test(x.grader_details['review-score'])).length} of ${r.length}`;
};
const costLine = `The cost, same runs: Haiku with kit v${kit.kitVersion} found the general off-by-one (B6) in ${b6(rows, 'kit')} runs, ${b6(rows, 'none')} without it. Kit v0.2.0 brought it back: ${b6(v02, 'kit-v02')}.`;

const data = {
  caption: `Replay of real eval runs, shortened: lines cut at …, ${Math.round(1 / SCALE)}× speed. ${values.date}, suite ${values.suite}: ${none.name} and ${kit.name}`,
  prompt,
  scale: SCALE,
  bugIds: key.bugs.map((b) => b.id),
  b2Label: bugLabel('B2'),
  panes: [
    { ...none, title: 'Claude Code, Haiku 5.5, no kit' },
    { ...kit, title: `Claude Code, Haiku 5.5, with angular-agent-kit v${kit.kitVersion}` },
  ],
  table,
  tableNote: `Suite ${values.suite}, ${values.date}, kit v${kit.kitVersion}: runs that found the bug, ${table[0].cells[0].of} per cell.`,
  b2Line,
  costLine,
  link: RESULTS_URL,
};

const template = readFileSync(join(HERE, 'replay.template.html'), 'utf8');
// A function, so `$` in the data is not read as a replacement pattern.
const html = template.replace(/\/\*DATA\*\/\s*null/, () =>
  JSON.stringify(data, null, 1).replace(/</g, '\\u003c'),
);
writeFileSync(values.out, html);
console.log(`${values.out}: ${none.name} (${none.graded}), ${kit.name} (${kit.graded}); ${b2Line}`);
