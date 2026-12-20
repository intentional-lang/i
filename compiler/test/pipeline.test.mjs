import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ADAPTERS, needsRoute } from '../src/harness/adapters.mjs';
import { normalize } from '../src/harness/events.mjs';
import { commandLine } from '../src/harness/run.mjs';
import { loadModule } from '../src/project.mjs';
import { init, installHooks, removeHooks } from '../src/setup.mjs';
import { get, resolveBase, undo } from '../src/snapshot.mjs';
import { areas, runCompile, runSync } from '../src/stages.mjs';
import { isClean, recordCommit, stagedCheck, status } from '../src/status.mjs';
import { edit, gitIn, makeShop, read } from './helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FAKE = path.join(HERE, 'fake-agent.mjs');

function withFakeHarness(root) {
  fs.mkdirSync(path.join(root, 'i', 'compiler'), { recursive: true });
  fs.writeFileSync(path.join(root, 'i', 'compiler', 'compiler.json'), JSON.stringify({
    harness: 'fake',
    harnesses: { fake: { hidden: ['node', FAKE, '{prompt}'], visible: ['node', FAKE, '{prompt}'] } },
  }));
}

const collect = () => {
  const events = [];
  return { events, emit: (event) => events.push(event) };
};

test('status lists code without an object, then nothing once i covers it', () => {
  const root = makeShop();
  const first = status(loadModule(root));
  assert.deepEqual(first.uncovered, ['src/shipping.js']);
  edit(root, 'i/CONTEXT.md', (s) => `${s}| shipping | objects/shop/shipping.i | shop | src/shipping.js |\n`);
  assert.equal(isClean(status(loadModule(root))), true);
});

test('a staged code change without its .i file is reported, and so is the commit afterwards', () => {
  const root = makeShop();
  edit(root, 'src/cart.js', (s) => s.replace('10', '12'));
  gitIn(root, 'add', 'src/cart.js');
  const staged = stagedCheck(loadModule(root));
  assert.equal(staged.stale[0].object, 'cart');
  gitIn(root, 'commit', '-qm', 'raise the limit');
  assert.equal(recordCommit(loadModule(root)), true);
  const result = status(loadModule(root));
  assert.equal(result.commits.length, 1);
  assert.equal(result.commits[0].subject, 'raise the limit');
});

test('a commit that carries its .i file is not queued', () => {
  const root = makeShop();
  edit(root, 'src/cart.js', (s) => s.replace('10', '12'));
  edit(root, 'i/objects/shop/cart.i', (s) => s.replace('10 items', '12 items'));
  gitIn(root, 'add', '-A');
  gitIn(root, 'commit', '-qm', 'raise the limit, with i');
  assert.equal(recordCommit(loadModule(root)), false);
});

test('hooks take out the Claude Code hooks of earlier versions', () => {
  const root = makeShop();
  fs.mkdirSync(path.join(root, '.claude'));
  fs.writeFileSync(path.join(root, '.claude/settings.json'), JSON.stringify({ model: 'x', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'if command -v i >/dev/null 2>&1; then i status --session --hook; fi' }] }] } }));
  installHooks(root);
  assert.deepEqual(JSON.parse(read(root, '.claude/settings.json')), { model: 'x' });
});

test('init and hooks write their files, chain into existing hooks, and come out again', () => {
  const root = makeShop({ withI: false });
  fs.mkdirSync(path.join(root, '.husky'), { recursive: true });
  fs.writeFileSync(path.join(root, '.husky', 'pre-commit'), '#!/bin/sh\nnpm test\n');
  gitIn(root, 'config', 'core.hooksPath', '.husky/_');
  fs.writeFileSync(path.join(root, 'AGENTS.md'), '# Agents\n\nOwn rules.\n');
  init(root);
  installHooks(root);
  installHooks(root);
  assert.ok(fs.existsSync(path.join(root, 'i/compiler/02-implement/CONTEXT.md')));
  assert.ok(fs.existsSync(path.join(root, 'i/_spec/language.md')));
  assert.match(read(root, 'i/CHEATSHEET.md'), /^# i cheat sheet/);
  assert.match(read(root, 'i/CHEATSHEET.html'), /<title>i cheat sheet<\/title>/);
  assert.match(read(root, 'i/CONTEXT.md'), /CHEATSHEET\.md/);
  const agents = read(root, 'AGENTS.md');
  assert.match(agents, /Own rules/);
  assert.equal(agents.match(/<!-- i -->/g).length, 1);
  assert.match(read(root, '.husky/post-commit'), /status --record-commit HEAD/);
  assert.equal(read(root, '.husky/pre-commit'), '#!/bin/sh\nnpm test\n');
  assert.equal(fs.existsSync(path.join(root, '.claude/settings.json')), false);
  edit(root, 'i/compiler/compiler.json', (s) => s.replace('"strict": false', '"strict": true'));
  installHooks(root);
  assert.match(read(root, '.husky/pre-commit'), /npm test[\s\S]*status --staged --hook/);
  removeHooks(root);
  assert.doesNotMatch(read(root, 'AGENTS.md'), /<!-- i -->/);
  assert.doesNotMatch(read(root, '.husky/pre-commit'), /status --staged/);
  assert.doesNotMatch(read(root, '.husky/post-commit'), /record-commit/);
  assert.match(read(root, '.husky/pre-commit'), /npm test/);
});

test('adapters build the command of each harness, and route a foreign model through magpie', async () => {
  const route = { base: 'http://127.0.0.1:3425' };
  const claude = await ADAPTERS.claude.launch({ prompt: 'p', model: 'sonnet', route: null, hidden: false, sessionId: 's' });
  assert.deepEqual(claude.args, ['--permission-mode', 'auto', '--model', 'sonnet', '--session-id', 's', 'p']);
  const runDir = fs.mkdtempSync(path.join(os.tmpdir(), 'i-run-'));
  const routed = await ADAPTERS.claude.launch({ prompt: 'p', model: 'openai/gpt-5.6-sol', route, hidden: true, sessionId: 's', runDir });
  const settings = JSON.parse(fs.readFileSync(routed.args[routed.args.indexOf('--settings') + 1], 'utf8'));
  assert.equal(settings.env.ANTHROPIC_BASE_URL, route.base);
  assert.equal(settings.env.ANTHROPIC_MODEL, 'openai/gpt-5.6-sol');
  const opencode = await ADAPTERS.opencode.launch({ prompt: 'p', model: 'codex/gpt-6.2-sol', route, hidden: true, runDir });
  assert.equal(opencode.args[opencode.args.indexOf('--model') + 1], 'i-magpie/codex/gpt-6.2-sol');
  assert.equal(JSON.parse(fs.readFileSync(opencode.env.OPENCODE_CONFIG, 'utf8')).provider['i-magpie'].options.baseURL, `${route.base}/v1`);
  const kimi = await ADAPTERS.kimi.launch({ prompt: 'p', model: 'kimi-for-coding', route: null, hidden: true, runDir });
  assert.equal(kimi.args.includes('--auto'), false);
  const hermes = await ADAPTERS.hermes.launch({ prompt: 'p', model: 'magpie/codex/gpt-6.2-sol', route, hidden: true, runDir });
  assert.deepEqual(hermes.args, ['--provider', 'i-magpie', '-m', 'codex/gpt-6.2-sol', '--yolo', '-z', 'p']);
  assert.match(fs.readFileSync(path.join(hermes.env.HERMES_HOME, 'config.yaml'), 'utf8'), /base_url: "http:\/\/127\.0\.0\.1:3425\/v1"/);
  const gemini = await ADAPTERS.gemini.launch({ prompt: 'p', model: 'magpie/codex/gpt-6.2-sol', route, hidden: true, runDir });
  assert.equal(gemini.args[gemini.args.indexOf('-m') + 1], 'codex/gpt-6.2-sol');
  assert.equal(JSON.parse(fs.readFileSync(path.join(gemini.env.GEMINI_CLI_HOME, '.gemini', 'settings.json'), 'utf8')).security.auth.selectedType, 'gemini-api-key');
  const codex = await ADAPTERS.codex.launch({ prompt: 'p', model: 'anthropic/claude-opus-5-5', route, hidden: true });
  assert.ok(codex.args.includes('model_provider="i-magpie"'));
  assert.equal(codex.args[0], 'exec');
  assert.equal(needsRoute(ADAPTERS.codex, 'gpt-5.6-sol'), false);
  assert.equal(needsRoute(ADAPTERS.codex, 'anthropic/claude-opus-5-5'), true);
  assert.equal(needsRoute(ADAPTERS.kimi, 'openai/gpt-5.6-sol'), true);
  assert.equal(needsRoute(ADAPTERS.opencode, 'magpie/openai/gpt-5.6-sol'), true);
  assert.equal(commandLine('kimi', ['-p', "it's"]), `kimi -p 'it'\\''s'`);
});

test('a routed Kimi run gets its own home with magpie as a provider, and the user config stays as it was', async () => {
  const root = makeShop();
  const own = path.join(root, 'kimi-own');
  fs.mkdirSync(own);
  fs.writeFileSync(path.join(own, 'config.toml'), 'default_model = "kimi-for-coding"\n');
  fs.writeFileSync(path.join(own, 'credentials.json'), '{}');
  process.env.KIMI_CODE_HOME = own;
  try {
    const runDir = path.join(root, 'run');
    const launch = await ADAPTERS.kimi.launch({ prompt: 'p', model: 'openai/gpt-5.6-sol', route: { base: 'http://127.0.0.1:3425' }, hidden: false, runDir, canType: true });
    const config = fs.readFileSync(path.join(launch.env.KIMI_CODE_HOME, 'config.toml'), 'utf8');
    assert.match(config, /\[providers\."i-magpie"\]/);
    assert.match(config, /\[models\."i\/openai\/gpt-5.6-sol"\]/);
    assert.deepEqual(launch.args, ['--auto', '-m', 'i/openai/gpt-5.6-sol']);
    assert.equal(launch.typePrompt, 'p');
    assert.ok(fs.lstatSync(path.join(launch.env.KIMI_CODE_HOME, 'credentials.json')).isSymbolicLink());
    assert.equal(fs.readFileSync(path.join(own, 'config.toml'), 'utf8'), 'default_model = "kimi-for-coding"\n');
  } finally {
    delete process.env.KIMI_CODE_HOME;
  }
});

test('events of claude, codex and opencode come out in one shape', () => {
  assert.deepEqual(normalize('claude', JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'hi' }, { type: 'tool_use', name: 'Edit', input: { file_path: 'a.js' } }] } })), [
    { type: 'text', text: 'hi' },
    { type: 'tool', name: 'Edit', status: 'start', detail: 'a.js' },
  ]);
  assert.deepEqual(normalize('codex', JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'done' } })), [{ type: 'text', text: 'done' }]);
  assert.equal(normalize('opencode', JSON.stringify({ type: 'step_finish', part: { tokens: { input: 3, output: 4 }, cost: 0.1 } }))[0].costUsd, 0.1);
  assert.deepEqual(normalize('claude', 'plain words'), [{ type: 'log', text: 'plain words' }]);
});

test('compile runs 01, 02 and 03 with any harness, keeps the code unsaved, and repairs a failed check', async () => {
  const root = makeShop();
  withFakeHarness(root);
  edit(root, 'src/shipping.js', (s) => `${s}// the person's unsaved work\n`);
  edit(root, 'i/objects/shop/cart.i', (s) => s.replace('10 items', '20 items'));
  const head = gitIn(root, 'rev-parse', 'HEAD');
  process.env.FAKE_BREAK_ONCE = '1';
  const { events, emit } = collect();
  try {
    const result = await runCompile(loadModule(root), { hidden: true, icmd: 'i' }, emit);
    assert.equal(result.status, 'done', JSON.stringify(events.filter((e) => e.type !== 'text'), null, 1));
  } finally {
    delete process.env.FAKE_BREAK_ONCE;
  }
  assert.match(read(root, 'src/cart.js'), /MAX_ITEMS = 20/);
  assert.match(read(root, 'src/shipping.js'), /unsaved work/);
  assert.doesNotMatch(read(root, 'i/objects/shop/cart.i'), /bogus/);
  assert.match(read(root, 'i/objects/shop/cart.i'), /origin session fake unknown 2026-12-21/);
  assert.equal(gitIn(root, 'rev-parse', 'HEAD'), head);
  assert.ok(events.some((e) => e.type === 'check' && e.ok === false));
  assert.ok(events.some((e) => e.type === 'check' && e.ok === true));
  const done = events.find((e) => e.type === 'done');
  assert.deepEqual(done.changed.map((c) => c.path).sort(), ['i/objects/shop/cart.i', 'src/cart.js']);
  assert.ok(get(root, 'compiled'));
  assert.match(read(root, 'i/compiler/03-record/output/changes.md'), /src\/cart.js/);
  const again = collect();
  assert.equal((await runCompile(loadModule(root), { hidden: true, icmd: 'i' }, again.emit)).status, 'nothing');
  assert.equal(resolveBase(root, 'compiled'), get(root, 'compiled'));
  undo(root);
  assert.match(read(root, 'src/cart.js'), /MAX_ITEMS = 10/);
  assert.match(read(root, 'i/objects/shop/cart.i'), /20 items/);
  assert.equal(get(root, 'compiled'), null);
  const after = collect();
  assert.equal((await runCompile(loadModule(root), { hidden: true, icmd: 'i' }, after.emit)).status, 'done');
});

test('in the editor, the compiler asks for a terminal and waits for done.json', async () => {
  const root = makeShop();
  withFakeHarness(root);
  edit(root, 'i/objects/shop/cart.i', (s) => s.replace('10 items', '20 items'));
  const launches = [];
  const emit = (event) => {
    if (event.type === 'launch') {
      launches.push(event);
      // The extension would run this command in a terminal tab.
      setTimeout(() => {
        const prompt = event.commandLine.match(/'([^']+)'$/)?.[1] ?? event.commandLine;
        import('node:child_process').then(({ execFileSync }) => execFileSync('node', [FAKE, prompt], { cwd: root }));
      }, 50);
    }
  };
  const result = await runCompile(loadModule(root), { editor: true, icmd: 'i' }, emit);
  assert.equal(result.status, 'done');
  assert.deepEqual(launches.map((l) => l.title), ['i · implement · fake', 'i · record · fake']);
  assert.match(launches[0].commandLine, /^node /);
});

test('sync describes code that no object covers, area by area', async () => {
  const root = makeShop();
  withFakeHarness(root);
  assert.deepEqual(areas(['src/a.js', 'src/b.js', 'lib/c.js']).map((a) => a.name), ['lib', 'src']);
  const { events, emit } = collect();
  const result = await runSync(loadModule(root), { hidden: true, icmd: 'i' }, emit);
  assert.equal(result.status, 'done', JSON.stringify(events.filter((e) => e.type !== 'text')));
  assert.ok(fs.existsSync(path.join(root, 'i/objects/shop/shipping.i')));
  assert.match(read(root, 'i/compiler/03-record/output/sync.md'), /src\/shipping.js/);
});

test('a harness that ends without done.json stops the compile, and the parent session variables stay out of it', async () => {
  const root = makeShop();
  const out = path.join(root, 'env.txt');
  fs.mkdirSync(path.join(root, 'i', 'compiler'), { recursive: true });
  fs.writeFileSync(path.join(root, 'i', 'compiler', 'compiler.json'), JSON.stringify({
    harness: 'quitter',
    harnesses: { quitter: { hidden: ['sh', '-c', `env > ${out}; echo '{"type":"text","text":"I will start now."}'`] } },
  }));
  edit(root, 'i/objects/shop/cart.i', (s) => s.replace('10 items', '20 items'));
  process.env.CLAUDECODE = '1';
  process.env.CLAUDE_CODE_SESSION_ID = 'parent';
  const { events, emit } = collect();
  try {
    const result = await runCompile(loadModule(root), { hidden: true, icmd: 'i' }, emit);
    assert.equal(result.status, 'stopped');
  } finally {
    delete process.env.CLAUDECODE;
    delete process.env.CLAUDE_CODE_SESSION_ID;
  }
  const stage = events.find((e) => e.type === 'stage' && e.status !== 'running');
  assert.match(stage.summary, /without writing done.json; its last words: I will start now/);
  const env = fs.readFileSync(out, 'utf8');
  assert.doesNotMatch(env, /^CLAUDECODE=/m);
  assert.doesNotMatch(env, /^CLAUDE_CODE_SESSION_ID=/m);
  assert.match(env, /^PATH=/m);
});
