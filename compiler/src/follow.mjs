/**
 * This module is the background recorder. After a commit that changed code without its
 * `.i` files, the post-commit hook starts it and returns at once, so nobody
 * waits and no session is interrupted. The recorder waits until the commits
 * stop for a moment, has an agent record the queued commits in i, and
 * commits the `.i` files on top. Two runners exist:
 *
 * - local: the recorder runs the harness of `compiler.json` in its print mode.
 * - hermes: the recorder puts a task on the Hermes kanban board, and the
 *   Hermes dispatcher runs it as a session of its own.
 *
 * The recorder stays out of the way of the person's own work: it waits while
 * a compile or sync runs, and it skips a round while a rebase or a merge is
 * under way or while someone edits `.i` files that are not compiled yet.
 */

import { writeOpen } from './open.mjs';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkModule, formatProblems } from './check.mjs';
import { loadModule, outputDir } from './project.mjs';
import { amend, git, isGit } from './snapshot.mjs';
import { renderSync, runSync } from './stages.mjs';
import { clearPending, pendingCommits, pendingFile, status } from './status.mjs';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'i.mjs');

function tryGit(root, args) {
  try {
    return git(root, args).trim();
  } catch {
    return null;
  }
}

/** gitFile returns the path of a file kept in git's own folder for this worktree, so nothing shows in the work tree. */
function gitFile(root, name) {
  const relative = isGit(root) ? tryGit(root, ['rev-parse', '--git-path', `i/${name}`]) : path.join('.i', name);
  const file = path.resolve(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return file;
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** lockHolder returns the holder of a lock, or null when nobody holds it or its process is gone. */
export function lockHolder(root, name) {
  const file = gitFile(root, `${name}.lock`);
  try {
    const holder = JSON.parse(fs.readFileSync(file, 'utf8'));
    return alive(holder.pid) ? holder : null;
  } catch {
    return null;
  }
}

/** This takes a lock for the current process, or returns false when a live process holds it. */
export function takeLock(root, name, info = {}) {
  if (lockHolder(root, name)) {
    return false;
  }
  fs.writeFileSync(gitFile(root, `${name}.lock`), JSON.stringify({ pid: process.pid, at: new Date().toISOString(), ...info }));
  return true;
}

export function releaseLock(root, name) {
  const file = gitFile(root, `${name}.lock`);
  try {
    if (JSON.parse(fs.readFileSync(file, 'utf8')).pid === process.pid) {
      fs.rmSync(file);
    }
  } catch {
    // Nobody held it.
  }
}

/**
 * The person's own agent runs (compile, implement, record, sync) hold the
 * `run` lock. While the background recorder holds it, they wait for it.
 */
export async function withRunLock(root, kind, emit, fn) {
  let told = false;
  while (!takeLock(root, 'run', { kind })) {
    if (!told) {
      emit({ type: 'log', text: 'The background recorder is writing i; this run starts when it is done.' });
      told = true;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  try {
    return await fn();
  } finally {
    releaseLock(root, 'run');
  }
}

/** busy returns the reason the recorder must not commit now, or null. */
export function busy(module) {
  const root = module.root;
  if (!isGit(root)) {
    return 'the project has no git';
  }
  for (const name of ['rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'BISECT_LOG']) {
    if (fs.existsSync(path.resolve(root, tryGit(root, ['rev-parse', '--git-path', name])))) {
      return `a ${name.toLowerCase().replace(/_head|_log|-merge|-apply/g, '')} is under way`;
    }
  }
  if (!tryGit(root, ['symbolic-ref', '-q', 'HEAD'])) {
    return 'HEAD is detached';
  }
  const dirty = tryGit(root, ['status', '--porcelain', '--', 'i']);
  if (dirty) {
    return 'i/ has changes nobody committed; the recorder runs after the next commit';
  }
  return null;
}

/** recorderState returns what the recorder of this worktree is doing and the outcome of its last round. `i status` shows them. */
export function recorderState(root) {
  const running = Boolean(lockHolder(root, 'follow'));
  let last = null;
  try {
    const lines = fs.readFileSync(gitFile(root, 'follow.log'), 'utf8').split('\n');
    last = lines.reverse().find((line) => /^(committed|skipped|the round ended|git stayed busy|The branch changed|Hermes)/.test(line)) ?? null;
  } catch {
    last = null;
  }
  return { running, last };
}

/** The post-commit hook calls this: it starts the recorder in the background, unless one runs already. */
export function launch(root) {
  if (lockHolder(root, 'follow')) {
    return false;
  }
  const log = fs.openSync(gitFile(root, 'follow.log'), 'a');
  const child = spawn(process.execPath, [BIN, 'follow'], { cwd: root, detached: true, stdio: ['ignore', log, log], env: process.env });
  child.unref();
  return true;
}

/** This waits until the queue has not changed for a while, so a series of commits makes one round. */
async function settle(module, quietMs) {
  const file = pendingFile(module);
  for (;;) {
    const changed = fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0;
    const wait = changed + quietMs - Date.now();
    if (wait <= 0) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(wait, 5000)));
  }
}

/** This commits the `.i` files the agent wrote, on the branch the round started on. */
function commitRecord(module, shas, branch, emit) {
  const root = module.root;
  if (tryGit(root, ['symbolic-ref', '-q', 'HEAD']) !== branch) {
    emit({ type: 'log', text: `The branch changed during the round; the .i changes stay unsaved on ${branch}.` });
    return null;
  }
  writeOpen(module);
  if (!tryGit(root, ['status', '--porcelain', '--', 'i'])) {
    return null;
  }
  const message = `i: record ${shas.join(', ')}`;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      git(root, ['add', '-A', '--', 'i']);
      git(root, ['commit', '--no-verify', '-q', '-m', message, '--', 'i']);
      const sha = tryGit(root, ['rev-parse', 'HEAD']);
      amend(root, 'compiled', sha, 'i');
      emit({ type: 'log', text: `committed ${sha.slice(0, 7)} ${message}` });
      return sha;
    } catch (error) {
      // Another git command holds the index; the next try waits a little.
      if (!/index\.lock/.test(String(error.stderr ?? error.message))) {
        throw error;
      }
      execFileSync('sleep', ['1']);
    }
  }
  emit({ type: 'log', text: 'git stayed busy; the .i changes stay unsaved.' });
  return null;
}

/** hermesBody returns the text of the Hermes task. The task runs the record stage, then `i follow --finish`. */
function hermesBody(module, icmd) {
  return [
    `Work in ${module.root}. It holds commits that changed code without its i files, listed in i/compiler/03-record/output/sync.md.`,
    'Read i/compiler/03-record/CONTEXT.md and follow its sync case for them.',
    'You are hermes. Sign the decisions and values you choose as hermes, and write your origin lines as `origin session hermes <session id> <date>`, with the id of your Hermes session.',
    `When the .i files are written, run \`${icmd} follow --finish\` in that folder. It checks i, commits the .i files and empties the queue. When it reports problems, fix them and run it again.`,
    'Change no code, and touch no file outside i/.',
  ].join('\n\n');
}

function writeSyncFile(module) {
  const result = status(module, {});
  const files = [...new Set(result.commits.flatMap((c) => [...c.uncovered, ...c.stale.flatMap((s) => s.code)]))].sort();
  const area = { name: 'queued commits', files };
  fs.writeFileSync(path.join(outputDir(module, '03-record'), 'sync.md'), renderSync(area, result));
  return result.commits.map((c) => c.sha);
}

/** finish is `i follow --finish`, which a Hermes session runs once it has written the `.i` files. */
export function finish(module, emit) {
  const result = checkModule(loadModule(module.root));
  if (result.problems.length) {
    emit({ type: 'check', ok: false, problems: result.problems.length, text: formatProblems(result.problems) });
    return { status: 'problems' };
  }
  const shas = pendingCommits(module).map((c) => c.sha);
  const branch = tryGit(module.root, ['symbolic-ref', '-q', 'HEAD']);
  const sha = commitRecord(module, shas, branch, emit);
  clearPending(module, shas);
  return { status: 'done', commit: sha };
}

/**
 * follow is `i follow`, which the post-commit hook starts. One recorder runs per
 * worktree; it takes rounds until the queue is empty.
 */
export async function follow(module, { icmd, emit, quietMs = Number(process.env.I_FOLLOW_QUIET_MS ?? 20000) }) {
  const root = module.root;
  if (!takeLock(root, 'follow')) {
    return { status: 'running' };
  }
  let recorded = false;
  try {
    for (let round = 0; round < 20; round += 1) {
      await settle(module, quietMs);
      const current = loadModule(root);
      const queued = pendingCommits(current);
      if (!queued.length) {
        return { status: recorded ? 'done' : 'nothing' };
      }
      const reason = busy(current);
      if (reason) {
        emit({ type: 'log', text: `skipped: ${reason}` });
        return { status: 'skipped', reason };
      }
      if (!takeLock(root, 'run', { kind: 'background' })) {
        emit({ type: 'log', text: 'skipped: a compile or a sync is running; the next commit starts the recorder again' });
        return { status: 'skipped' };
      }
      emit({ type: 'log', text: `${new Date().toISOString()} recording ${queued.map((c) => c.sha).join(', ')}` });
      if ((current.config.background ?? 'local') === 'hermes') {
        // The Hermes session holds the run lock until `i follow --finish`; the lock dies with this process otherwise.
        releaseLock(root, 'run');
        return hermesTask(current, icmd, emit);
      }
      const branch = tryGit(root, ['symbolic-ref', '-q', 'HEAD']);
      try {
        const result = await runSync(current, { hidden: true, background: true, commitsOnly: true, icmd }, emit);
        if (result.status === 'done') {
          commitRecord(current, result.commits ?? [], branch, emit);
          recorded = true;
        } else if (result.status !== 'nothing') {
          emit({ type: 'log', text: `the round ended ${result.status}; the queue stays for the next one` });
          return result;
        }
      } finally {
        releaseLock(root, 'run');
      }
    }
    return { status: 'done' };
  } finally {
    releaseLock(root, 'follow');
  }
}

function hermesTask(module, icmd, emit) {
  const shas = writeSyncFile(module);
  const profile = module.config.hermesProfile ?? 'default';
  const args = [
    'kanban', 'create', `i: record ${shas.length} commits of ${path.basename(module.root)}`,
    '--assignee', profile,
    '--workspace', `dir:${module.root}`,
    '--body', hermesBody(module, icmd),
    '--idempotency-key', `i:${module.root}:${shas.at(-1)}`,
    '--json',
  ];
  try {
    const out = execFileSync('hermes', args, { cwd: module.root, encoding: 'utf8' });
    emit({ type: 'log', text: `Hermes task created: ${out.trim()}` });
    return { status: 'queued' };
  } catch (error) {
    emit({ type: 'log', text: `Hermes refused the task: ${String(error.stderr ?? error.message).trim()}` });
    return { status: 'failed' };
  }
}

