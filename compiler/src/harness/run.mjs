/**
 * The compiler runs one harness for one stage, until the agent writes the
 * stage's `output/done.json`. It runs the harness in one of three ways:
 *
 * - editor: the compiler prints a `launch` event, the VS Code extension opens
 *   the command in a terminal tab, and the compiler waits for done.json.
 * - visible: the harness takes over the current terminal through the user's
 *   own shell, so shell functions and profiles apply.
 * - hidden: the harness runs in its print mode and its JSON lines become events.
 */

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { ensure } from '../magpie.mjs';
import { needsRoute } from './adapters.mjs';
import { normalize } from './events.mjs';
import { gitTop, isGit, git } from '../snapshot.mjs';

/**
 * A harness gets the person's own environment, without the variables of an
 * agent session that the compiler itself may run in. One such session is a
 * Claude Code session that made the commit the recorder follows. The harness starts as a session
 * of its own.
 */
const PARENT_SESSION = /^(CLAUDECODE|CLAUDE_CODE_(SESSION_ID|CHILD_SESSION|SESSION_ATTENDED|ENTRYPOINT|MESSAGING_\w+|EXECPATH|CHILD_NOTES_DIR|STARTER_\w+)|CLAUDE_PID|CODEX_(THREAD_ID|SESSION_ID)|OPENCODE_SESSION\w*)$/;

export function childEnv(extra = {}) {
  const env = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!PARENT_SESSION.test(name)) {
      env[name] = value;
    }
  }
  return { ...env, ...extra };
}

/** shellQuote quotes one argument for a POSIX shell. */
export function shellQuote(arg) {
  return /^[A-Za-z0-9_./:=@%+-]+$/.test(arg) ? arg : `'${String(arg).replace(/'/g, `'\\''`)}'`;
}

export function commandLine(command, args) {
  return [command, ...args].map(shellQuote).join(' ');
}

/** runDirFor returns a folder for the files of one run. The folder sits inside git's own folder, so nothing shows in the work tree. */
export function runDirFor(root, id) {
  let base;
  if (isGit(root)) {
    const gitPath = git(gitTop(root), ['rev-parse', '--git-path', 'i/runs']).trim();
    base = path.isAbsolute(gitPath) ? gitPath : path.join(gitTop(root), gitPath);
  } else {
    base = path.join(root, '.i', 'runs');
  }
  const dir = path.join(base, id);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function readDone(file) {
  try {
    const done = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { status: done.status ?? 'done', summary: done.summary ?? '' };
  } catch {
    return null;
  }
}

function waitFor(file, child, { pollMs = 500 } = {}) {
  return new Promise((resolve) => {
    let finished = false;
    const finish = (value) => {
      if (!finished) {
        finished = true;
        clearInterval(timer);
        resolve(value);
      }
    };
    const timer = setInterval(() => {
      if (fs.existsSync(file) && readDone(file)) {
        finish({ by: 'done' });
      }
    }, pollMs);
    child?.on('exit', (code) => finish({ by: 'exit', code }));
  });
}

function stop(child) {
  if (!child || child.exitCode !== null) {
    return;
  }
  child.kill('SIGTERM');
  setTimeout(() => child.exitCode === null && child.kill('SIGKILL'), 3000).unref();
}

/**
 * prepare builds the launch of a harness. A launch holds the route through
 * magpie when the model needs it, the command line and its environment.
 */
export async function prepare({ adapter, model, prompt, hidden, canType, root, config, stage }) {
  const runId = `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}-${stage}-${crypto.randomBytes(3).toString('hex')}`;
  const runDir = runDirFor(root, runId);
  const sessionId = crypto.randomUUID();
  let route = null;
  let routedModel = model;
  if (needsRoute(adapter, model)) {
    const base = config.magpie ?? 'http://127.0.0.1:3425';
    await ensure(base);
    route = { base };
    routedModel = model.replace(/^magpie\//, '');
  }
  const spec = await adapter.launch({ prompt, model: routedModel, route, hidden, canType, runDir, sessionId, cwd: root });
  return { ...spec, runId, runDir, sessionId: adapter.id === 'claude' ? sessionId : null, routed: Boolean(route), model: routedModel };
}

/**
 * execute runs a prepared launch and resolves with `{ status, summary, sessionId }`.
 * @param {Object} launch    from prepare
 * @param {Object} options
 * @param {'editor'|'visible'|'hidden'} options.mode
 * @param {string} options.root
 * @param {string} options.doneFile
 * @param {string} options.title     the name of the terminal tab
 * @param {boolean} [options.stay]   keep a visible harness open once the stage is done
 * @param {(event: Object) => void} options.emit
 */
export async function execute(launch, { mode, root, doneFile, title, stay = false, emit, format }) {
  fs.rmSync(doneFile, { force: true });
  const env = launch.env ?? {};
  let sessionId = launch.sessionId;

  if (mode === 'editor') {
    emit({
      type: 'launch',
      title,
      cwd: root,
      commandLine: commandLine(launch.command, launch.args),
      env,
      typePrompt: launch.typePrompt ?? null,
      doneFile,
    });
    await waitFor(doneFile, null);
    return { ...readDone(doneFile), sessionId };
  }

  if (mode === 'visible') {
    const shell = process.env.SHELL || '/bin/sh';
    emit({ type: 'stage-log', text: `$ ${commandLine(launch.command, launch.args)}` });
    const child = spawn(shell, ['-ic', commandLine(launch.command, launch.args)], {
      cwd: root,
      env: childEnv(env),
      stdio: 'inherit',
    });
    const first = await waitFor(doneFile, child);
    if (first.by === 'done' && !stay) {
      process.stderr.write(`\n\ni: ${title} wrote done.json; closing the harness in 5 seconds (--stay keeps it open)\n`);
      await new Promise((resolve) => setTimeout(resolve, 5000));
      stop(child);
    }
    if (child.exitCode === null) {
      await new Promise((resolve) => child.on('exit', resolve));
    }
    return { ...(readDone(doneFile) ?? { status: 'stopped', summary: 'the harness closed before the stage was done' }), sessionId };
  }

  // The user's shell runs the command, so a harness wrapped in a shell function or a profile starts as it does by hand.
  const shell = process.env.SHELL || '/bin/sh';
  const child = spawn(shell, ['-ic', commandLine(launch.command, launch.args)], { cwd: root, env: childEnv(env), stdio: ['ignore', 'pipe', 'pipe'] });
  let lastText = '';
  let lastError = '';
  let lastLog = '';
  let lastDelta = false;
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    for (const event of normalize(format, line)) {
      if (event.type === 'session' && !sessionId) {
        sessionId = event.id;
      }
      if (event.type === 'text') {
        lastText = event.delta && lastDelta ? lastText + event.text : event.text;
      }
      lastDelta = event.type === 'text' && Boolean(event.delta);
      if (event.type === 'error') {
        lastError = event.message;
      }
      emit(event);
    }
  });
  readline.createInterface({ input: child.stderr }).on('line', (line) => {
    if (line.trim()) {
      lastLog = line.trim();
      emit({ type: 'log', text: line });
    }
  });
  const first = await waitFor(doneFile, child);
  if (first.by === 'done') {
    const exited = await Promise.race([
      new Promise((resolve) => child.on('exit', () => resolve(true))),
      new Promise((resolve) => setTimeout(() => resolve(false), 20000)),
    ]);
    if (!exited) {
      stop(child);
    }
  } else if (child.exitCode === null) {
    await new Promise((resolve) => child.on('exit', resolve));
  }
  const done = readDone(doneFile);
  if (done) {
    return { ...done, sessionId };
  }
  // A stage is done only when its agent says so in done.json; an exit without it means the agent stopped early.
  return {
    status: child.exitCode === 0 ? 'stopped' : 'failed',
    summary: child.exitCode === 0
      ? `the harness ended without writing done.json${lastText ? `; its last words: ${lastText.slice(0, 300)}` : ''}`
      : `the harness exited with code ${child.exitCode}: ${(lastError || lastText || lastLog || 'it gave no reason').slice(0, 300)}`,
    sessionId,
  };
}
