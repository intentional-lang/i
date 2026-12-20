/**
 * This module runs the pipeline. `compile` runs 01-diff, 02-implement and
 * 03-record, and `sync` runs 03-record over the code that i does not describe yet. Each stage
 * writes into its `output/` folder, where a person can read and edit it.
 */

import { writeOpen } from './open.mjs';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { checkModule, formatProblems } from './check.mjs';
import { diffModule, hasWork, renderDiff } from './diff.mjs';
import { adapterFor, needsRoute } from './harness/adapters.mjs';
import { execute, prepare } from './harness/run.mjs';
import { loadModule, outputDir } from './project.mjs';
import { changedBetween, git, isGit, resolveBase, startRun, take } from './snapshot.mjs';
import { clearPending, status } from './status.mjs';

const MAX_REPAIRS = 3;

/** agentOptions builds the options every agent stage shares from the flags and `compiler.json`. */
export function agentOptions(module, flags) {
  const config = module.config;
  const harness = flags.harness ?? config.harness ?? 'claude';
  const adapter = adapterFor(harness, config);
  return {
    adapter,
    model: flags.model ?? config.model ?? null,
    mode: flags.editor ? 'editor' : flags.hidden || config.hidden ? 'hidden' : 'visible',
    stay: Boolean(flags.stay),
    icmd: flags.icmd,
  };
}

function clearOutputs(module, stage, names) {
  const dir = outputDir(module, stage);
  for (const name of names) {
    fs.rmSync(path.join(dir, name), { force: true });
  }
  return dir;
}

async function pause(emit, stage, flags) {
  if (!flags.step) {
    return;
  }
  emit({ type: 'pause', stage, text: `Paused before ${stage}. Edit the outputs if you want, then continue.` });
  const rl = readline.createInterface({ input: process.stdin, output: flags.editor ? undefined : process.stderr });
  await new Promise((resolve) => rl.question(flags.editor ? '' : `Press Enter to run ${stage}. `, () => {
    rl.close();
    resolve();
  }));
}

/** agentStage runs one agent stage, and the check rounds after 03-record. */
async function agentStage(module, stage, prompt, options, emit, { title }) {
  const doneFile = path.join(outputDir(module, stage), 'done.json');
  const launch = await prepare({
    adapter: options.adapter,
    model: options.model,
    prompt,
    hidden: options.mode === 'hidden',
    canType: options.mode === 'editor',
    root: module.root,
    config: module.config,
    stage,
  });
  emit({ type: 'stage', stage, status: 'running', harness: options.adapter.id, model: launch.model, routed: launch.routed });
  const result = await execute(launch, {
    mode: options.mode,
    root: module.root,
    doneFile,
    title,
    stay: options.stay,
    emit,
    format: options.adapter.format,
  });
  fillSession(module, result.sessionId);
  emit({ type: 'stage', stage, status: result.status, summary: result.summary });
  return result;
}

/**
 * An agent rarely knows its own session id, so the prompt asks it to write
 * `@session`, and the compiler puts in the id it read from the harness.
 */
function fillSession(module, sessionId) {
  const id = !sessionId ? 'unknown' : /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(sessionId) ? sessionId.slice(0, 8) : sessionId;
  const visit = (dir) => {
    for (const entry of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(file);
      } else if (entry.name.endsWith('.i')) {
        const text = fs.readFileSync(file, 'utf8');
        if (text.includes('@session')) {
          fs.writeFileSync(file, text.replaceAll('@session', id));
        }
      }
    }
  };
  visit(module.objectsDir);
}

/** signature returns who the agent is. The agent's `decision`, `chosen by` and `origin` lines carry it. */
export function signature(options) {
  const name = options.adapter.id;
  const model = options.model ? options.model.replace(/^magpie\//, '') : null;
  return `You are ${name}${model ? `, running the model ${model}` : ''}. Sign the decisions and values you choose as ${name}, and write your origin lines as \`origin session ${name} @session <date>${model ? ` model ${model}` : ''}\`, with \`@session\` as it is: the compiler puts in the id of this session.`;
}

export function checkCommand(options) {
  return `${options.icmd} check`;
}

/** emitOpen rewrites `i/OPEN.md` and reports how many questions wait for a person. */
function emitOpen(module, emit) {
  const { waiting } = writeOpen(module, { slots: true });
  if (waiting) {
    emit({ type: 'open', count: waiting, file: 'i/open.i' });
  }
}

/** recordStage runs 03-record, then the check rounds. */
async function recordStage(module, options, emit, { prompt, title }) {
  clearOutputs(module, '03-record', ['done.json', 'report.md', 'check.md']);
  let result = await agentStage(module, '03-record', prompt, options, emit, { title });
  for (let round = 1; round <= MAX_REPAIRS && result.status === 'done'; round += 1) {
    const fresh = loadModule(module.root);
    const check = checkModule(fresh);
    if (!check.problems.length) {
      emit({ type: 'check', ok: true, counts: check.counts });
      emitOpen(fresh, emit);
      return result;
    }
    emit({ type: 'check', ok: false, problems: check.problems.length, round });
    const dir = outputDir(module, '03-record');
    fs.writeFileSync(path.join(dir, 'check.md'), `# Check problems, round ${round}\n\n${formatProblems(check.problems)}\n`);
    fs.rmSync(path.join(dir, 'done.json'), { force: true });
    const repair = `The check of i/ reports problems, listed in i/compiler/03-record/output/check.md. Fix each of them as i/compiler/03-record/CONTEXT.md says, run \`${checkCommand(options)}\` until it is clean, then write i/compiler/03-record/output/done.json again.`;
    result = await agentStage(module, '03-record', repair, options, emit, { title: `${title} · repair ${round}` });
  }
  const last = checkModule(loadModule(module.root));
  emitOpen(module, emit);
  if (last.problems.length) {
    emit({ type: 'check', ok: false, problems: last.problems.length, final: true, text: formatProblems(last.problems) });
    return { ...result, status: result.status === 'done' ? 'check-failed' : result.status };
  }
  return result;
}

/** `i diff` runs stage 01 alone. */
export function runDiff(module, flags, emit) {
  // An answer typed in i/open.i goes under its question first, so the diff sees it.
  const { missed } = writeOpen(module, { apply: true });
  for (const lost of missed) {
    emit({ type: 'log', text: `i/open.i: the answer "${lost.answer}" found no question "${lost.text}" in i/${lost.file}; it stays in i/open.i` });
  }
  const fromCode = (flags.base ?? module.config.base) === 'code';
  const baseId = fromCode ? null : resolveBase(module.root, flags.base ?? module.config.base ?? 'compiled');
  const result = diffModule(module, baseId, { fromCode });
  const file = path.join(outputDir(module, '01-diff'), 'diff.md');
  fs.writeFileSync(file, renderDiff(module, result));
  const changes = result.objects.reduce((n, o) => n + o.changes.length, 0);
  emit({ type: 'diff', file: path.relative(module.root, file), objects: result.objects.length, changes, work: hasWork(result), base: fromCode ? 'code' : baseId });
  return result;
}

function branchFirst(module, flags, emit) {
  if (!flags.branch || !isGit(module.root)) {
    return;
  }
  const name = `i/compile-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}`;
  git(module.root, ['switch', '-c', name]);
  emit({ type: 'log', text: `on a new branch ${name}, with the unsaved work carried over` });
}

function commitIfAsked(module, flags, message, emit) {
  if (!flags.commit || !isGit(module.root)) {
    return;
  }
  git(module.root, ['add', '-A', '--', '.']);
  try {
    git(module.root, ['commit', '-m', message]);
    emit({ type: 'log', text: `committed: ${message}` });
  } catch {
    emit({ type: 'log', text: 'nothing to commit' });
  }
}

/** `i implement` runs stage 02 on the diff that stage 01 wrote. */
export async function runImplement(module, flags, emit) {
  const options = agentOptions(module, flags);
  clearOutputs(module, '02-implement', ['done.json', 'plan.md']);
  startRun(module.root);
  emit({ type: 'snapshot', label: 'before' });
  const prompt = `You run stage 02-implement of the i compiler in this project. Read i/compiler/02-implement/CONTEXT.md and do what it says. ${signature(options)}`;
  return agentStage(module, '02-implement', prompt, options, emit, { title: `i · implement · ${options.adapter.id}` });
}

function writeChanges(module) {
  const before = resolveBase(module.root, 'before');
  if (!before) {
    return [];
  }
  const now = take(module.root, 'after');
  const changes = changedBetween(module.root, before, now).filter((c) => !c.path.startsWith('i/compiler/'));
  const lines = changes.map((c) => `- ${{ A: 'added', M: 'changed', D: 'deleted' }[c.status] ?? c.status} \`${c.path}\``);
  fs.writeFileSync(path.join(outputDir(module, '03-record'), 'changes.md'), `# Files the implement run changed\n\n${lines.join('\n') || 'None.'}\n`);
  return changes;
}

/** `i record` runs stage 03 after an implement run. */
export async function runRecord(module, flags, emit) {
  const options = agentOptions(module, flags);
  writeChanges(module);
  const prompt = `You run stage 03-record of the i compiler in this project, after an implement run. Read i/compiler/03-record/CONTEXT.md and do what it says. ${signature(options)} The check command is \`${checkCommand(options)}\`.`;
  const result = await recordStage(module, options, emit, { prompt, title: `i · record · ${options.adapter.id}` });
  if (result.status === 'done') {
    take(module.root, 'compiled');
    emit({ type: 'snapshot', label: 'compiled' });
  }
  return result;
}

/** `i compile` runs stages 01, 02 and 03. */
export async function runCompile(module, flags, emit) {
  const diff = runDiff(module, flags, emit);
  if (!hasWork(diff)) {
    emit({ type: 'done', status: 'nothing', summary: 'No change to implement: the .i files match the base.' });
    return { status: 'nothing' };
  }
  await pause(emit, '02-implement', flags);
  branchFirst(module, flags, emit);
  const implement = await runImplement(module, flags, emit);
  if (implement.status !== 'done') {
    emit({ type: 'done', status: implement.status, summary: implement.summary, stage: '02-implement' });
    return implement;
  }
  commitIfAsked(module, flags, 'i: implement the changed .i files', emit);
  await pause(emit, '03-record', flags);
  const record = await runRecord(module, flags, emit);
  commitIfAsked(module, flags, 'i: record the implement run in i', emit);
  const before = resolveBase(module.root, 'before');
  const changed = before ? changedBetween(module.root, before, take(module.root, 'after')).filter((c) => !c.path.startsWith('i/compiler/')) : [];
  emit({ type: 'done', status: record.status, summary: record.summary, changed, before });
  return record;
}

/** areas groups paths by their first folder, or by their first two folders when one folder holds many files. */
export function areas(paths, max = 40) {
  const byFirst = new Map();
  for (const p of paths) {
    const parts = p.split('/');
    const key = parts.length > 1 ? parts[0] : '.';
    byFirst.set(key, [...(byFirst.get(key) ?? []), p]);
  }
  const out = [];
  for (const [key, files] of byFirst) {
    if (files.length <= max || key === '.') {
      out.push({ name: key, files });
      continue;
    }
    const bySecond = new Map();
    for (const p of files) {
      const parts = p.split('/');
      const sub = parts.length > 2 ? `${parts[0]}/${parts[1]}` : key;
      bySecond.set(sub, [...(bySecond.get(sub) ?? []), p]);
    }
    for (const [name, list] of bySecond) {
      out.push({ name, files: list });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function renderSync(area, result) {
  const inArea = (file) => area.files.includes(file);
  const commits = result.commits.filter((c) => [...c.uncovered, ...c.stale.flatMap((s) => s.code)].some(inArea));
  const stale = [...result.unsaved.stale, ...result.commits.flatMap((c) => c.stale)].filter((s) => s.code.some(inArea));
  const drift = result.drift.filter((d) => inArea(d.path) || area.files.some((f) => f.startsWith(d.path)));
  const lines = [
    `# Sync: ${area.name}`,
    '',
    'Bring i up to the code of this area, as the sync case of `i/compiler/03-record/CONTEXT.md` says.',
    '',
    '## Code of the area',
    '',
    ...area.files.map((f) => `- \`${f}\``),
    '',
  ];
  if (stale.length) {
    lines.push('## Objects to update', '', ...[...new Map(stale.map((s) => [s.object, s])).values()].map((s) => `- ${s.object}${s.file ? ` (\`${s.file}\`)` : ''}: ${s.code.filter(inArea).join(', ')}`), '');
  }
  if (commits.length) {
    lines.push('## Commits i has not recorded', '', ...commits.map((c) => `- ${c.sha} ${c.subject}`), '');
  }
  if (drift.length) {
    lines.push('## Code lines that point at code that is gone', '', ...drift.map((d) => `- \`${d.file}:${d.line}\` ${d.path}${d.symbol ? ` ${d.symbol}` : ''}: ${d.problem}`), '');
  }
  return `${lines.join('\n')}\n`;
}

/** `i sync` runs 03-record over the code that i does not describe yet. Each run covers one area. */
export async function runSync(module, flags, emit) {
  const options = agentOptions(module, flags);
  const result = status(module, { since: flags.since, paths: flags.paths });
  const ofCommits = result.commits.flatMap((c) => [...c.uncovered, ...c.stale.flatMap((s) => s.code)]);
  const files = new Set(flags.commitsOnly ? ofCommits : [
    ...(flags.since && !flags.all ? [] : result.uncovered),
    ...result.unsaved.uncovered,
    ...result.unsaved.stale.flatMap((s) => s.code),
    ...ofCommits,
    ...result.drift.map((d) => d.path),
  ]);
  if (!files.size) {
    emit({ type: 'done', status: 'nothing', summary: 'i is in line with the code.' });
    return { status: 'nothing' };
  }
  const list = areas([...files].sort());
  const dir = outputDir(module, '03-record');
  fs.writeFileSync(path.join(dir, 'areas.md'), `# Sync areas\n\n${list.map((a) => `- ${a.name}: ${a.files.length} files`).join('\n')}\n`);
  emit({ type: 'areas', areas: list.map((a) => ({ name: a.name, files: a.files.length })) });
  await pause(emit, '03-record', flags);
  // The background recorder leaves the snapshots of the person's own runs alone.
  if (!flags.background) {
    startRun(module.root);
  }
  const outcomes = [];
  for (const area of list) {
    fs.writeFileSync(path.join(dir, 'sync.md'), renderSync(area, result));
    const prompt = `You run stage 03-record of the i compiler in this project, in its sync case, for the area ${area.name} listed in i/compiler/03-record/output/sync.md. Read i/compiler/03-record/CONTEXT.md and do what it says. ${signature(options)} The check command is \`${checkCommand(options)}\`.`;
    const outcome = await recordStage(module, options, emit, { prompt, title: `i · sync · ${area.name} · ${options.adapter.id}` });
    outcomes.push({ area: area.name, ...outcome });
    if (outcome.status !== 'done') {
      break;
    }
  }
  const ok = outcomes.length === list.length && outcomes.every((o) => o.status === 'done');
  if (ok) {
    clearPending(module, result.commits.map((c) => c.sha));
    if (!flags.background) {
      take(module.root, 'compiled');
    }
  }
  if (!flags.background) {
    commitIfAsked(module, flags, 'i: sync i with the code', emit);
  }
  emit({ type: 'done', status: ok ? 'done' : outcomes.at(-1)?.status ?? 'stopped', summary: outcomes.map((o) => `${o.area}: ${o.status}`).join(', ') });
  return { status: ok ? 'done' : 'stopped', outcomes, commits: result.commits.map((c) => c.sha) };
}

export { needsRoute };
