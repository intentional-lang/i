// The i extension runs the i compiler on the open folder. The compiler
// prints one JSON event per line; for each agent stage it asks the extension
// to open the harness in a terminal tab, where the user watches it work and
// can type into it.

const vscode = require('vscode');
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const indent = require('./indent');
const questions = require('./questions');

let statusItem;
let output;
let running = null;
// outOfLine holds what the last `i status` found out of line, so the status bar can show it.
let outOfLine = null;
let offeredSync = false;
// openCount is how many questions wait for an answer in this project.
let openCount = 0;
let statusTimer = null;
const terminals = new Map();

function config() {
  return vscode.workspace.getConfiguration('i');
}

function workspaceRoot() {
  const editor = vscode.window.activeTextEditor;
  const folder = editor ? vscode.workspace.getWorkspaceFolder(editor.document.uri) : vscode.workspace.workspaceFolders?.[0];
  return folder?.uri.fsPath ?? null;
}

// A copy of the i repository has the compiler two folders up; a packaged extension carries its own copy.
function compilerScript(context) {
  const own = config().get('compiler.path');
  const candidates = [own, path.join(context.extensionPath, '..', '..', 'compiler', 'bin', 'i.mjs'), path.join(context.extensionPath, 'compiler', 'bin', 'i.mjs')];
  return candidates.find((file) => file && fs.existsSync(file)) ?? null;
}

// VS Code runs on Electron, which can run a node script when ELECTRON_RUN_AS_NODE is set.
function nodeCommand() {
  return { command: process.execPath, env: { ELECTRON_RUN_AS_NODE: '1' } };
}

function runCompiler(context, args, cwd) {
  const script = compilerScript(context);
  if (!script) {
    throw new Error('the i compiler was not found; set i.compiler.path');
  }
  const node = nodeCommand();
  return spawn(node.command, [script, ...args], { cwd, env: { ...process.env, ...node.env } });
}

function compilerJson(context, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = runCompiler(context, [...args, '--json'], cwd);
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { err += chunk; });
    child.on('close', () => {
      const line = out.trim().split('\n').filter(Boolean).pop();
      try {
        resolve(JSON.parse(line));
      } catch {
        reject(new Error(err.trim() || 'the compiler printed nothing'));
      }
    });
  });
}

function updateStatus(text) {
  const harness = config().get('harness') || 'claude';
  const model = config().get('model') || 'default model';
  const behind = outOfLine?.count ? `  $(warning) ${outOfLine.count} not in i` : '';
  const asked = openCount ? `  $(question) ${openCount} open` : '';
  statusItem.text = text ?? `$(play) i: ${harness} · ${model}${behind}${asked}`;
  statusItem.tooltip = outOfLine?.count
    ? `i: ${outOfLine.summary}. Click for Sync, Compile and the rest.`
    : 'i: compile, sync, or pick a harness and a model';
  statusItem.show();
}

// SnapshotProvider is a document provider that shows a file as it was in a snapshot. The review diff uses it.
class SnapshotProvider {
  provideTextDocumentContent(uri) {
    const { root, id, file } = JSON.parse(uri.query);
    return new Promise((resolve) => {
      execFile('git', ['show', `${id}:${file}`], { cwd: root, maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => resolve(error ? '' : stdout));
    });
  }
}

async function review(root, before, changed) {
  if (!changed?.length) {
    return;
  }
  const items = changed
    .sort((a, b) => Number(!a.path.endsWith('.i')) - Number(!b.path.endsWith('.i')))
    .map((change) => ({ label: change.path, description: { A: 'added', M: 'changed', D: 'deleted' }[change.status] ?? change.status, change }));
  const picked = await vscode.window.showQuickPick(items, { title: `i: ${changed.length} files changed, .i files first`, canPickMany: false });
  if (!picked) {
    return;
  }
  const relativeTop = await new Promise((resolve) => execFile('git', ['rev-parse', '--show-prefix'], { cwd: root }, (e, out) => resolve(e ? '' : out.trim())));
  const left = vscode.Uri.from({ scheme: 'i-snapshot', path: `/${picked.change.path}`, query: JSON.stringify({ root, id: before, file: `${relativeTop}${picked.change.path}` }) });
  const right = vscode.Uri.file(path.join(root, picked.change.path));
  await vscode.commands.executeCommand('vscode.diff', left, right, `${picked.change.path}: before the agent ↔ now`);
}

function openTerminal(event) {
  const terminal = vscode.window.createTerminal({ name: event.title, cwd: event.cwd, env: event.env });
  terminals.set(terminal, event.doneFile);
  terminal.show(false);
  terminal.sendText(event.commandLine, true);
  if (event.typePrompt) {
    const delay = config().get('promptDelayMs') ?? 4000;
    setTimeout(() => terminal.sendText(event.typePrompt, true), delay);
  }
}

async function start(context, command, extra = []) {
  const root = workspaceRoot();
  if (!root) {
    vscode.window.showErrorMessage('i: open a folder first');
    return;
  }
  if (running) {
    vscode.window.showWarningMessage('i: a run is already going; stop it first');
    return;
  }
  await vscode.workspace.saveAll(false);
  const c = config();
  const args = [command, '--editor', '--harness', c.get('harness') || 'claude'];
  if (c.get('model')) {
    args.push('--model', c.get('model'));
  }
  if (c.get('base') && command === 'compile') {
    args.push('--base', c.get('base'));
  }
  if (c.get('hidden')) {
    args.push('--hidden');
  }
  args.push(...extra);

  output.clear();
  output.appendLine(`i ${args.join(' ')}`);
  const child = runCompiler(context, args, root);
  running = child;
  updateStatus(`$(sync~spin) i: ${command}`);
  vscode.commands.executeCommand('setContext', 'i.running', true);

  let inDelta = false;
  readline.createInterface({ input: child.stdout }).on('line', async (line) => {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      output.appendLine(line);
      return;
    }
    if (event.type === 'text' && event.delta) {
      // A streamed reply comes in pieces, which join on one line.
      output.append(event.text);
      inDelta = true;
      return;
    }
    if (inDelta) {
      output.appendLine('');
      inDelta = false;
    }
    switch (event.type) {
      case 'diff':
        output.appendLine(event.work ? `01-diff: ${event.changes} changes in ${event.objects} objects` : '01-diff: no change to implement');
        if (event.work) {
          const doc = await vscode.workspace.openTextDocument(path.join(root, event.file));
          vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside, preview: true, preserveFocus: true });
        }
        break;
      case 'launch':
        output.appendLine(`${event.title}: ${event.commandLine}`);
        openTerminal(event);
        break;
      case 'pause': {
        const choice = await vscode.window.showInformationMessage(`i: ${event.text}`, 'Continue', 'Stop');
        if (choice === 'Continue') {
          child.stdin.write('\n');
        } else {
          child.kill('SIGTERM');
        }
        break;
      }
      case 'stage':
        output.appendLine(event.status === 'running'
          ? `${event.stage}: ${event.harness}${event.model ? ` with ${event.model}` : ''}${event.routed ? ' through magpie' : ''}`
          : `${event.stage}: ${event.status}${event.summary ? `, ${event.summary}` : ''}`);
        if (event.status === 'running') {
          updateStatus(`$(sync~spin) i: ${event.stage}`);
        }
        break;
      case 'check':
        output.appendLine(event.ok ? 'check: clean' : `check: ${event.problems} problems${event.text ? `\n${event.text}` : ''}`);
        break;
      case 'areas':
        output.appendLine(`sync: ${event.areas.map((a) => `${a.name} (${a.files})`).join(', ')}`);
        break;
      case 'text':
        output.appendLine(event.text);
        break;
      case 'tool':
        output.appendLine(`  ${event.name}${event.detail ? ` ${event.detail}` : ''}`);
        break;
      case 'done':
        output.appendLine(`${event.status}${event.summary ? `: ${event.summary}` : ''}`);
        if (event.status === 'done' || event.status === 'nothing') {
          vscode.window.showInformationMessage(`i: ${event.summary || event.status}`);
        } else {
          vscode.window.showWarningMessage(`i: ${event.status}${event.summary ? `, ${event.summary}` : ''}`);
        }
        if (event.before && event.changed?.length) {
          review(root, event.before, event.changed);
        }
        break;
      default:
        if (event.text) {
          output.appendLine(event.text);
        }
    }
  });
  readline.createInterface({ input: child.stderr }).on('line', (line) => output.appendLine(line));
  child.on('close', (code) => {
    running = null;
    vscode.commands.executeCommand('setContext', 'i.running', false);
    updateStatus();
    scheduleCheck(context);
    if (code && code !== 0) {
      output.show(true);
    }
  });
}

function stopRun() {
  if (running) {
    running.kill('SIGTERM');
  }
  for (const [terminal] of terminals) {
    terminal.dispose();
  }
  terminals.clear();
}

async function pickHarness(context) {
  const root = workspaceRoot() ?? process.cwd();
  const info = await compilerJson(context, ['harnesses'], root);
  const items = info.harnesses.map((h) => ({
    label: h.id,
    description: h.installed ? h.version : 'not installed',
    detail: h.label,
    id: h.id,
  }));
  const picked = await vscode.window.showQuickPick(items, { title: 'i: harness' });
  if (picked) {
    await config().update('harness', picked.id, vscode.ConfigurationTarget.Workspace);
    updateStatus();
    await pickModel(context, info);
  }
}

async function pickModel(context, known) {
  const root = workspaceRoot() ?? process.cwd();
  const info = known ?? await compilerJson(context, ['harnesses'], root);
  const harness = info.harnesses.find((h) => h.id === (config().get('harness') || 'claude'));
  const items = [
    { label: '$(dash) default model', description: 'the harness picks', value: '' },
    ...(harness?.models ?? []).map((m) => ({ label: m, description: `native to ${harness.id}`, value: m })),
    ...info.magpie.models.map((m) => ({ label: m, description: 'through magpie', value: m })),
    { label: '$(edit) another model…', value: null },
  ];
  const picked = await vscode.window.showQuickPick(items, {
    title: info.magpie.running ? 'i: model' : `i: model (magpie is ${info.magpie.installed ? 'stopped' : 'not installed'}, so only native models are listed)`,
    matchOnDescription: true,
  });
  if (!picked) {
    return;
  }
  let value = picked.value;
  if (value === null) {
    value = await vscode.window.showInputBox({ prompt: 'Model id, such as sonnet, gpt-5.6-sol or magpie/openai/gpt-5.6-sol' });
    if (value === undefined) {
      return;
    }
  }
  await config().update('model', value || undefined, vscode.ConfigurationTarget.Workspace);
  updateStatus();
}

async function menu(context) {
  const items = running
    ? [{ label: '$(debug-stop) Stop', run: () => stopRun() }]
    : [
      ...(workspaceRoot() && !fs.existsSync(path.join(workspaceRoot(), 'i', 'CONTEXT.md'))
        ? [{ label: '$(new-folder) Init', detail: 'add i/ to this project, with the cheat sheet and the hooks', run: () => initProject(context) }]
        : []),
      { label: '$(play) Compile', detail: 'implement the .i files you changed, then rewrite them into proper i', run: () => start(context, 'compile') },
      { label: '$(debug-step-over) Compile step by step', detail: 'pause before each agent stage', run: () => start(context, 'compile', ['--step']) },
      { label: '$(sync) Sync', detail: 'bring i up to code written without it', run: () => start(context, 'sync') },
      { label: '$(question) Open questions', description: openCount ? `${openCount} wait for an answer` : 'none', run: () => openQuestions(context) },
      { label: '$(list-unordered) Status', run: () => showStatus(context) },
      { label: '$(book) Cheat sheet', detail: 'everything you need to write i, on one page', run: () => openCheatSheet(context) },
      { label: '$(markdown) Cheat sheet as text', run: () => openCheatSheet(context, 'md') },
      { label: '$(discard) Undo the last agent run', run: () => undo(context) },
      { label: '$(server-process) Harness…', description: config().get('harness') || 'claude', run: () => pickHarness(context) },
      { label: '$(symbol-misc) Model…', description: config().get('model') || 'default', run: () => pickModel(context) },
    ];
  const picked = await vscode.window.showQuickPick(items, { title: 'i' });
  picked?.run();
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** describeOutOfLine turns the JSON of `i status` into a count and a sentence. */
function describeOutOfLine(status) {
  const files = status.uncovered.length + status.unsaved.uncovered.length;
  const parts = [
    files && `${plural(files, 'source file has', 'source files have')} no object`,
    status.commits.length && `${plural(status.commits.length, 'commit is', 'commits are')} not recorded`,
    status.drift.length && `${plural(status.drift.length, 'code line points', 'code lines point')} at code that is gone`,
  ].filter(Boolean);
  return { count: files + status.commits.length + status.drift.length, summary: parts.join(', ') };
}

/** checkOutOfLine runs `i status` quietly, shows what it found in the status bar, and offers Sync once per window. */
function checkOutOfLine(context) {
  const root = workspaceRoot();
  if (!root || running || !fs.existsSync(path.join(root, 'i', 'CONTEXT.md'))) {
    return;
  }
  let json = '';
  const child = runCompiler(context, ['status', '--json'], root);
  child.stdout.on('data', (chunk) => { json += chunk; });
  child.on('close', async () => {
    try {
      outOfLine = describeOutOfLine(JSON.parse(json.trim().split('\n').pop()));
    } catch {
      return;
    }
    updateStatus();
    if (!outOfLine.count || offeredSync) {
      return;
    }
    offeredSync = true;
    const pick = await vscode.window.showInformationMessage(`i: ${outOfLine.summary}.`, 'Sync', 'Show');
    if (pick === 'Sync') {
      start(context, 'sync');
    } else if (pick === 'Show') {
      showStatus(context);
    }
  });
}

/** refreshQuestions runs `i open`, which sends answers typed in i/open.i back to their lines and rewrites the list. */
function refreshQuestions(context) {
  const root = workspaceRoot();
  if (!root || running || !fs.existsSync(path.join(root, 'i', 'CONTEXT.md'))) {
    return;
  }
  let json = '';
  const child = runCompiler(context, ['open', '--json'], root);
  child.stdout.on('data', (chunk) => { json += chunk; });
  child.on('close', () => {
    try {
      const event = JSON.parse(json.trim().split('\n').pop());
      openCount = event.count;
      for (const answer of event.missed ?? []) {
        vscode.window.showWarningMessage(`i: the answer "${answer.text}" found no open question at i/${answer.file}:${answer.line}. It stays in i/open.i.`);
      }
    } catch {
      return;
    }
    updateStatus();
  });
}

/** openQuestions shows i/open.i, after bringing it up to date. */
async function openQuestions(context) {
  const root = workspaceRoot();
  if (!root) {
    return;
  }
  const child = runCompiler(context, ['open'], root);
  await new Promise((resolve) => child.on('close', resolve));
  const file = path.join(root, 'i', 'open.i');
  if (fs.existsSync(file)) {
    await vscode.window.showTextDocument(vscode.Uri.file(file));
  }
}

/** scheduleCheck runs the quiet checks a few seconds after the last save, so a burst of saves runs them once. */
function scheduleCheck(context) {
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    refreshQuestions(context);
    checkOutOfLine(context);
  }, 3000);
}

async function showStatus(context) {
  const root = workspaceRoot();
  const child = runCompiler(context, ['status'], root);
  output.clear();
  child.stdout.on('data', (chunk) => output.append(chunk.toString()));
  child.stderr.on('data', (chunk) => output.append(chunk.toString()));
  output.show(true);
}

/** initProject adds i/ to the open folder, then offers to have an agent describe the code that exists. */
function initProject(context) {
  const root = workspaceRoot();
  if (!root) {
    vscode.window.showWarningMessage('i: open a folder first.');
    return;
  }
  const child = runCompiler(context, ['init'], root);
  output.clear();
  child.stderr.on('data', (chunk) => output.append(chunk.toString()));
  child.on('close', async (code) => {
    if (code !== 0) {
      output.show(true);
      return;
    }
    updateStatus();
    const choice = await vscode.window.showInformationMessage('i: the i/ folder is ready. Have an agent describe the code that exists?', 'Sync', 'Later');
    if (choice === 'Sync') {
      start(context, 'sync', ['--all']);
    }
  });
}

async function undo(context) {
  const choice = await vscode.window.showWarningMessage('i: put the code back as it was before the last agent run?', { modal: true }, 'Undo');
  if (choice === 'Undo') {
    const child = runCompiler(context, ['undo'], workspaceRoot());
    child.stderr.on('data', (chunk) => output.appendLine(chunk.toString().trim()));
  }
}

/** openCheatSheet opens the project's cheat sheet, or the copy the extension ships when the project has none: the page in the browser, or the text in a preview. */
function openCheatSheet(context, kind = 'html') {
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const own = folder && path.join(folder, 'i', `CHEATSHEET.${kind}`);
  const file = vscode.Uri.file(own && fs.existsSync(own) ? own : path.join(context.extensionPath, 'docs', `cheatsheet.${kind}`));
  return kind === 'html' ? vscode.env.openExternal(file) : vscode.commands.executeCommand('markdown.showPreview', file);
}

function activate(context) {
  output = vscode.window.createOutputChannel('i');
  statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusItem.command = 'i.menu';
  updateStatus();
  scheduleCheck(context);
  context.subscriptions.push(
    output,
    statusItem,
    vscode.workspace.registerTextDocumentContentProvider('i-snapshot', new SnapshotProvider()),
    indent.register(vscode),
    ...questions.register(vscode),
    vscode.commands.registerCommand('i.openQuestions', () => openQuestions(context)),
    vscode.commands.registerCommand('i.menu', () => menu(context)),
    vscode.commands.registerCommand('i.cheatSheet', () => openCheatSheet(context)),
    vscode.commands.registerCommand('i.compile', () => start(context, 'compile')),
    vscode.commands.registerCommand('i.compileStep', () => start(context, 'compile', ['--step'])),
    vscode.commands.registerCommand('i.sync', () => start(context, 'sync')),
    vscode.commands.registerCommand('i.syncPath', (uri) => {
      const root = workspaceRoot();
      start(context, 'sync', uri && root ? [path.relative(root, uri.fsPath) || '.'] : []);
    }),
    vscode.workspace.onDidSaveTextDocument(() => scheduleCheck(context)),
    vscode.commands.registerCommand('i.status', () => showStatus(context)),
    vscode.commands.registerCommand('i.init', () => initProject(context)),
    vscode.commands.registerCommand('i.undo', () => undo(context)),
    vscode.commands.registerCommand('i.stop', () => stopRun()),
    vscode.commands.registerCommand('i.pickHarness', () => pickHarness(context)),
    vscode.commands.registerCommand('i.pickModel', () => pickModel(context)),
    vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration('i') && updateStatus()),
    vscode.window.onDidCloseTerminal((terminal) => {
      const doneFile = terminals.get(terminal);
      terminals.delete(terminal);
      if (doneFile && running && !fs.existsSync(doneFile)) {
        fs.writeFileSync(doneFile, JSON.stringify({ status: 'stopped', summary: 'the terminal was closed before the stage was done' }));
      }
    }),
  );
}

function deactivate() {
  stopRun();
}

module.exports = { activate, deactivate };
