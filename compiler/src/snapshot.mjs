/**
 * This module takes snapshots of a working folder in any state: with unsaved
 * changes or untracked files, on any branch, in any worktree. A snapshot is a
 * git commit object that the module builds from a temporary index and keeps
 * under `refs/worktree/i/`. The user's index, branch and history stay
 * untouched, and each worktree keeps its own snapshots. A folder without git
 * keeps file copies under `.i/snapshots/`.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const IDENTITY = {
  GIT_AUTHOR_NAME: 'i compiler',
  GIT_AUTHOR_EMAIL: 'i@localhost',
  GIT_COMMITTER_NAME: 'i compiler',
  GIT_COMMITTER_EMAIL: 'i@localhost',
};

export function git(root, args, { env = {}, input } = {}) {
  return execFileSync('git', args, {
    cwd: root,
    env: { ...process.env, ...env },
    input,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function tryGit(root, args, options) {
  try {
    return git(root, args, options).trim();
  } catch {
    return null;
  }
}

export function isGit(root) {
  return tryGit(root, ['rev-parse', '--is-inside-work-tree']) === 'true';
}

/** gitTop returns the folder git works in, which can sit above the project root. */
export function gitTop(root) {
  return tryGit(root, ['rev-parse', '--show-toplevel']);
}

const refName = (label) => `refs/worktree/i/${label}`;

/** take snapshots the whole working folder, keeps the snapshot under a label and returns its id. */
export function take(root, label) {
  if (!isGit(root)) {
    return takeCopy(root, label);
  }
  const top = gitTop(root);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'i-index-'));
  const index = path.join(tmp, 'index');
  const env = { ...IDENTITY, GIT_INDEX_FILE: index };
  try {
    if (tryGit(top, ['rev-parse', '--verify', '-q', 'HEAD'])) {
      git(top, ['read-tree', 'HEAD'], { env });
    }
    git(top, ['add', '-A', '--', '.'], { env });
    const tree = git(top, ['write-tree'], { env }).trim();
    const commit = git(top, ['commit-tree', tree, '-m', `i snapshot ${label} ${new Date().toISOString()}`], { env }).trim();
    git(top, ['update-ref', refName(label), commit]);
    return commit;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** get returns the id kept under a label, or null. */
export function get(root, label) {
  if (!isGit(root)) {
    const dir = copyDir(root, label);
    return fs.existsSync(dir) ? dir : null;
  }
  return tryGit(root, ['rev-parse', '--verify', '-q', refName(label)]);
}

/** This keeps an existing snapshot under another label. */
export function set(root, label, id) {
  if (isGit(root)) {
    git(gitTop(root), ['update-ref', refName(label), id]);
    return;
  }
  const dir = copyDir(root, label);
  if (path.resolve(id) !== path.resolve(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.cpSync(id, dir, { recursive: true });
  }
}

/** This drops the snapshot kept under a label. */
export function forget(root, label) {
  if (isGit(root)) {
    tryGit(gitTop(root), ['update-ref', '-d', refName(label)]);
    return;
  }
  fs.rmSync(copyDir(root, label), { recursive: true, force: true });
}

/**
 * Every agent run starts here: the compiler takes the `before` snapshot and
 * keeps the `compiled` one of that moment, so `i undo` can put both back.
 */
export function startRun(root) {
  const compiled = get(root, 'compiled');
  if (compiled) {
    set(root, 'compiled-before', compiled);
  } else {
    forget(root, 'compiled-before');
  }
  return take(root, 'before');
}

/** `i undo` puts back the code as it was before the last agent run, and the last compile as it was then. */
export function undo(root) {
  const changes = restore(root, 'before');
  const compiled = get(root, 'compiled-before');
  if (compiled) {
    set(root, 'compiled', compiled);
  } else {
    forget(root, 'compiled');
  }
  return changes;
}

/**
 * resolveBase returns the commit or folder that a base names. A base is
 * `compiled`, `before`, or any git ref.
 * `compiled` falls back to HEAD when nothing was compiled yet.
 */
export function resolveBase(root, base) {
  if (base === 'compiled' || base === 'before') {
    const own = get(root, base);
    if (own) {
      return own;
    }
    if (base === 'compiled' && isGit(root)) {
      return tryGit(root, ['rev-parse', '--verify', '-q', 'HEAD']);
    }
    return null;
  }
  if (!isGit(root)) {
    throw new Error(`--base ${base} needs git`);
  }
  const id = tryGit(root, ['rev-parse', '--verify', '-q', `${base}^{commit}`]);
  if (!id) {
    throw new Error(`--base ${base} names no commit`);
  }
  return id;
}

/** topPath returns a path relative to the project root as git sees it from the top of the repository. */
function topPath(root, relative) {
  const top = gitTop(root);
  return path.relative(top, path.join(root, relative)).split(path.sep).join('/') || '.';
}

/**
 * The background recorder commits `.i` files on top of the person's work.
 * This carries the files a commit changed under a folder into the snapshot
 * kept under a label, so the next compile does not take the recorder's lines
 * for edits to implement. A label with no snapshot stays as it is.
 */
export function amend(root, label, commit, dir) {
  const id = get(root, label);
  if (!id || !isGit(root)) {
    return null;
  }
  const top = gitTop(root);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'i-index-'));
  const env = { ...IDENTITY, GIT_INDEX_FILE: path.join(tmp, 'index') };
  try {
    git(top, ['read-tree', id], { env });
    const changes = git(top, ['diff-tree', '--no-commit-id', '-r', '--name-status', commit, '--', topPath(root, dir)]).split('\n').filter(Boolean);
    for (const change of changes) {
      const [status, file] = change.split('\t');
      if (status === 'D') {
        git(top, ['update-index', '--force-remove', '--', file], { env });
      } else {
        const [mode, , blob] = git(top, ['ls-tree', commit, '--', file]).trim().split(/\s+/);
        git(top, ['update-index', '--add', '--cacheinfo', `${mode},${blob},${file}`], { env });
      }
    }
    const tree = git(top, ['write-tree'], { env }).trim();
    const next = git(top, ['commit-tree', tree, '-p', id, '-m', `i snapshot ${label}, with ${commit}`], { env }).trim();
    git(top, ['update-ref', refName(label), next]);
    return next;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** readAt returns the content of a file at a snapshot or commit, or null when the file did not exist. */
export function readAt(root, id, relative) {
  if (!id) {
    return null;
  }
  if (!isGit(root)) {
    const file = path.join(id, relative);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  }
  try {
    return git(gitTop(root), ['show', `${id}:${topPath(root, relative)}`]);
  } catch {
    return null;
  }
}

/** listAt lists the files under a folder at a snapshot or commit. The paths are relative to the project root. */
export function listAt(root, id, relativeDir) {
  if (!id) {
    return [];
  }
  if (!isGit(root)) {
    const dir = path.join(id, relativeDir);
    return fs.existsSync(dir) ? walk(dir).map((file) => path.posix.join(relativeDir, file)) : [];
  }
  const top = gitTop(root);
  const prefix = topPath(root, '.');
  const out = tryGit(top, ['ls-tree', '-r', '--name-only', id, '--', topPath(root, relativeDir)]) ?? '';
  return out.split('\n').filter(Boolean).map((file) => (prefix && prefix !== '.' ? path.posix.relative(prefix, file) : file));
}

/** changedBetween returns the paths that differ between two snapshots as `{ status, path }` entries. The paths are relative to the project root. */
export function changedBetween(root, from, to, relativeDir = '.') {
  if (!isGit(root)) {
    return changedCopies(root, from, to, relativeDir);
  }
  const top = gitTop(root);
  const prefix = topPath(root, '.');
  const args = ['diff', '--name-status', '--no-renames', from, to, '--', topPath(root, relativeDir)];
  const out = tryGit(top, args) ?? '';
  return out.split('\n').filter(Boolean).map((row) => {
    const [status, file] = row.split('\t');
    return { status, path: prefix && prefix !== '.' ? path.posix.relative(prefix, file) : file };
  });
}

/**
 * `i undo` puts back the paths of the working folder that changed since a
 * snapshot, as they were at that snapshot. The compiler keeps the state before the undo under `undone`.
 */
export function restore(root, label = 'before') {
  const target = get(root, label);
  if (!target) {
    throw new Error(`no ${label} snapshot to restore`);
  }
  const now = take(root, 'undone');
  const changes = changedBetween(root, target, now);
  for (const change of changes) {
    const file = path.join(root, change.path);
    if (change.status === 'A') {
      fs.rmSync(file, { force: true });
    } else {
      const content = isGit(root)
        ? execFileSync('git', ['show', `${target}:${topPath(root, change.path)}`], { cwd: gitTop(root), maxBuffer: 256 * 1024 * 1024 })
        : fs.readFileSync(path.join(target, change.path));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    }
  }
  return changes;
}

// A folder without git keeps plain copies, which leave out what never belongs in one.

const SKIP = new Set(['.git', '.i', 'node_modules']);

function walk(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walk(full, base));
    } else if (entry.isFile()) {
      out.push(path.relative(base, full).split(path.sep).join('/'));
    }
  }
  return out;
}

function copyDir(root, label) {
  return path.join(root, '.i', 'snapshots', label);
}

function takeCopy(root, label) {
  const dir = copyDir(root, label);
  fs.rmSync(dir, { recursive: true, force: true });
  for (const file of walk(root)) {
    const target = path.join(dir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(root, file), target);
  }
  return dir;
}

function changedCopies(root, from, to, relativeDir) {
  const list = (dir) => (dir && fs.existsSync(path.join(dir, relativeDir)) ? walk(path.join(dir, relativeDir)).map((f) => path.posix.join(relativeDir, f)) : []);
  const a = new Set(list(from));
  const b = new Set(list(to));
  const out = [];
  for (const file of b) {
    if (!a.has(file)) {
      out.push({ status: 'A', path: file });
    } else if (!fs.readFileSync(path.join(from, file)).equals(fs.readFileSync(path.join(to, file)))) {
      out.push({ status: 'M', path: file });
    }
  }
  for (const file of a) {
    if (!b.has(file)) {
      out.push({ status: 'D', path: file });
    }
  }
  return out;
}
