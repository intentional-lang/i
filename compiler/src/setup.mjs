/**
 * `i init` and `i hooks` write the files that make a project an i project, and
 * the reminders that keep i maintained when someone works without the compiler.
 * Every block the compiler writes into a file of the user sits between
 * markers, so the compiler can update it or take it out again.
 */

import { renderOpen } from './open.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readConfig, STAGES } from './project.mjs';
import { git, gitTop, isGit } from './snapshot.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TEMPLATES = path.join(HERE, '..', 'templates');
export const SPEC = path.join(HERE, '..', '..', 'spec');
/** CHEATSHEET is the one page that teaches people to write i; `i init` puts it at `i/CHEATSHEET.md`. */
export const CHEATSHEET = path.join(HERE, '..', '..', 'docs', 'cheatsheet.md');
/** VISUAL_CHEATSHEET is the same page drawn for the eye and for print; `i init` puts it at `i/CHEATSHEET.html`. */
export const VISUAL_CHEATSHEET = path.join(HERE, '..', '..', 'docs', 'cheatsheet.html');

const MARK_START = '<!-- i -->';
const MARK_END = '<!-- /i -->';
const HOOK_START = '# i:start';
const HOOK_END = '# i:end';

const template = (name) => fs.readFileSync(path.join(TEMPLATES, name), 'utf8');

function fill(text, values) {
  return text.replace(/\{\{(\w+)\}\}/g, (_, key) => values[key] ?? '');
}

function writeIfMissing(file, content) {
  if (fs.existsSync(file)) {
    return false;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return true;
}

/** upsertBlock puts a marked block into a file. The block replaces the old one, or goes at the end when there is none. */
export function upsertBlock(file, block, { start = MARK_START, end = MARK_END, header = '' } = {}) {
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : header;
  const pattern = new RegExp(`${escape(start)}[\\s\\S]*?${escape(end)}\\n?`);
  const next = pattern.test(current)
    ? current.replace(pattern, `${block.trimEnd()}\n`)
    : `${current}${current && !current.endsWith('\n') ? '\n' : ''}${current.trim() ? '\n' : ''}${block.trimEnd()}\n`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next);
}

export function removeBlock(file, { start = MARK_START, end = MARK_END } = {}) {
  if (!fs.existsSync(file)) {
    return;
  }
  const pattern = new RegExp(`\\n?${escape(start)}[\\s\\S]*?${escape(end)}\\n?`);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(pattern, '\n'));
}

function escape(text) {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

/** iCommand returns the command that runs the compiler from a hook. It is `i` when `i` is on PATH, and otherwise this copy run through node. */
export function iCommand() {
  try {
    execFileSync('sh', ['-c', 'command -v i'], { stdio: 'ignore' });
    return 'i';
  } catch {
    return `node ${JSON.stringify(path.join(HERE, '..', 'bin', 'i.mjs'))}`;
  }
}

const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * productName returns the product name of a project. It takes the name of the
 * repository from the origin remote, else the name of the top folder of git,
 * else the name of the folder.
 * A clone or a worktree in a folder of another name keeps the product's name.
 */
function productName(root) {
  if (isGit(root)) {
    try {
      const url = git(root, ['remote', 'get-url', 'origin']).trim();
      const last = url.replace(/\.git$/, '').split(/[/:]/).filter(Boolean).pop();
      if (last) {
        return last;
      }
    } catch {
      // The project has no origin remote.
    }
    const common = git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']).trim();
    return path.basename(path.dirname(common));
  }
  return path.basename(root);
}

function repositoryName(root) {
  if (!isGit(root)) {
    return 'this folder';
  }
  try {
    const url = git(root, ['remote', 'get-url', 'origin']).trim();
    const match = url.match(/[:/]([^/:]+\/[^/]+?)(\.git)?$/);
    return match ? match[1] : 'this repository';
  } catch {
    return 'this repository';
  }
}

/** `i init` makes `i/` in a project, and leaves every file that already exists as it is. */
export function init(root, { product } = {}) {
  const name = slug(product ?? productName(root));
  const iDir = path.join(root, 'i');
  const made = [];
  const add = (file, content) => writeIfMissing(file, content) && made.push(path.relative(root, file));
  add(path.join(iDir, 'CONTEXT.md'), fill(template('module/CONTEXT.md'), { product: name, repository: repositoryName(root) }));
  add(path.join(iDir, 'CHEATSHEET.md'), fs.readFileSync(CHEATSHEET, 'utf8'));
  add(path.join(iDir, 'CHEATSHEET.html'), fs.readFileSync(VISUAL_CHEATSHEET, 'utf8'));
  add(path.join(iDir, 'open.i'), renderOpen([]));
  add(path.join(iDir, 'objects', '.gitkeep'), '');
  add(path.join(iDir, 'compiler', 'compiler.json'), template('module/compiler/compiler.json'));
  for (const stage of STAGES) {
    add(path.join(iDir, 'compiler', stage, 'CONTEXT.md'), template(`module/compiler/${stage}/CONTEXT.md`));
    add(path.join(iDir, 'compiler', stage, 'output', '.gitkeep'), '');
  }
  for (const file of ['language.md', 'states.md', 'organisation.md', 'compiler.md']) {
    if (fs.existsSync(path.join(SPEC, file))) {
      add(path.join(iDir, '_spec', file), fs.readFileSync(path.join(SPEC, file), 'utf8'));
    }
  }
  upsertBlock(path.join(root, '.gitignore'), [
    '# i:start',
    'i/compiler/*/output/*',
    '!i/compiler/*/output/.gitkeep',
    '.i/',
    '# i:end',
  ].join('\n'), { start: HOOK_START, end: HOOK_END });
  return { product: name, made };
}

/** hooksDir returns the folder git runs hooks from, and whether the project chose it. */
function hooksDir(root) {
  const top = gitTop(root);
  let configured = '';
  try {
    configured = git(top, ['config', '--get', 'core.hooksPath']).trim();
  } catch {
    configured = '';
  }
  if (configured) {
    const dir = path.resolve(top, configured);
    // husky runs the hooks of `.husky/` through its own `.husky/_` folder
    return path.basename(dir) === '_' && path.basename(path.dirname(dir)) === '.husky' ? path.dirname(dir) : dir;
  }
  const gitPath = git(top, ['rev-parse', '--git-path', 'hooks']).trim();
  return path.isAbsolute(gitPath) ? gitPath : path.join(top, gitPath);
}

/**
 * HOOK_LINES holds the git hooks. The post-commit hook queues a commit that changed code
 * without its `.i` files and starts the background recorder; it returns at
 * once. The pre-commit hook, which blocks such a commit, exists only for a
 * project that sets `strict` in `compiler.json`.
 */
const HOOK_LINES = {
  'pre-commit': (i) => `${i} status --staged --hook || exit $?`,
  'post-commit': (i) => `${i} status --record-commit HEAD >/dev/null 2>&1 || true`,
};

/** `i hooks` installs the instruction files, the git hooks and the skill. */
export function installHooks(root) {
  const i = iCommand();
  const done = [];

  upsertBlock(path.join(root, 'AGENTS.md'), fill(template('agents-block.md'), { i: 'i' }));
  done.push('AGENTS.md');
  upsertBlock(path.join(root, 'CLAUDE.md'), template('claude-pointer.md'));
  done.push('CLAUDE.md');
  if (fs.existsSync(path.join(root, 'GEMINI.md'))) {
    upsertBlock(path.join(root, 'GEMINI.md'), template('claude-pointer.md'));
    done.push('GEMINI.md');
  }

  if (isGit(root)) {
    const dir = hooksDir(root);
    const strict = Boolean(readConfig(root).strict);
    for (const [name, line] of Object.entries(HOOK_LINES)) {
      const file = path.join(dir, name);
      if (name === 'pre-commit' && !strict) {
        removeBlock(file, { start: HOOK_START, end: HOOK_END });
        continue;
      }
      upsertBlock(file, [HOOK_START, line(i), HOOK_END].join('\n'), { start: HOOK_START, end: HOOK_END, header: '#!/bin/sh\n' });
      fs.chmodSync(file, 0o755);
      done.push(path.relative(root, file) || file);
    }
  }

  const settingsFile = path.join(root, '.claude', 'settings.json');
  // Earlier versions hooked into Claude Code; the background recorder replaces that.
  if (fs.existsSync(settingsFile)) {
    const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    dropClaudeHooks(settings);
    fs.writeFileSync(settingsFile, `${JSON.stringify(settings, null, 2)}\n`);
  }

  const skill = fill(fs.readFileSync(path.join(TEMPLATES, 'skill', 'i', 'SKILL.md'), 'utf8'), { i: 'i' });
  for (const dir of ['.claude/skills/i', '.agents/skills/i']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
    fs.writeFileSync(path.join(root, dir, 'SKILL.md'), skill);
    done.push(`${dir}/SKILL.md`);
  }
  return done;
}

/** This takes the Claude Code hooks of earlier versions of i out of a settings file. */
function dropClaudeHooks(settings) {
  for (const event of ['PreToolUse', 'Stop']) {
    const entries = settings.hooks?.[event];
    if (!entries) {
      continue;
    }
    settings.hooks[event] = entries.filter((entry) => !/i status --(agent-commit|session) --hook/.test(JSON.stringify(entry)));
    if (!settings.hooks[event].length) {
      delete settings.hooks[event];
    }
  }
  if (settings.hooks && !Object.keys(settings.hooks).length) {
    delete settings.hooks;
  }
}

export function removeHooks(root) {
  for (const file of ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md']) {
    removeBlock(path.join(root, file));
  }
  if (isGit(root)) {
    const dir = hooksDir(root);
    for (const name of Object.keys(HOOK_LINES)) {
      removeBlock(path.join(dir, name), { start: HOOK_START, end: HOOK_END });
    }
  }
  const settingsFile = path.join(root, '.claude', 'settings.json');
  if (fs.existsSync(settingsFile)) {
    const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    dropClaudeHooks(settings);
    fs.writeFileSync(settingsFile, `${JSON.stringify(settings, null, 2)}\n`);
  }
  for (const dir of ['.claude/skills/i', '.agents/skills/i']) {
    fs.rmSync(path.join(root, dir), { recursive: true, force: true });
  }
}
