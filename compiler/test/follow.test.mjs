import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { busy, finish, follow, lockHolder, takeLock, releaseLock } from '../src/follow.mjs';
import { loadModule } from '../src/project.mjs';
import { installHooks } from '../src/setup.mjs';
import { get, take } from '../src/snapshot.mjs';
import { pendingCommits, recordCommit } from '../src/status.mjs';
import { edit, gitIn, makeShop, read } from './helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FAKE = path.join(HERE, 'fake-agent.mjs');
const BIN = path.join(HERE, '..', 'bin', 'i.mjs');

/** shop makes a shop whose compiler.json names the fake harness. It commits the shop so i/ is clean. */
function shop(extra = {}) {
  const root = makeShop();
  fs.mkdirSync(path.join(root, 'i', 'compiler'), { recursive: true });
  fs.writeFileSync(path.join(root, 'i', 'compiler', 'compiler.json'), JSON.stringify({
    harness: 'fake',
    harnesses: { fake: { hidden: ['node', FAKE, '{prompt}'], visible: ['node', FAKE, '{prompt}'] } },
    ...extra,
  }));
  fs.writeFileSync(path.join(root, '.gitignore'), 'i/compiler/*/output/*\n');
  gitIn(root, 'add', '-A');
  gitIn(root, 'commit', '-qm', 'i setup');
  return root;
}

function commitCode(root, message = 'raise the limit') {
  edit(root, 'src/cart.js', (s) => s.replace(/MAX_ITEMS = \d+/, 'MAX_ITEMS = 12'));
  gitIn(root, 'commit', '-qam', message);
  return recordCommit(loadModule(root));
}

const quiet = { icmd: 'i', emit: () => {}, quietMs: 0 };

test('the recorder writes the .i files of a queued commit and commits them on top, code untouched', async () => {
  const root = shop();
  take(root, 'compiled');
  assert.equal(commitCode(root), true);
  edit(root, 'src/shipping.js', (s) => `${s}// unsaved work of the person\n`);
  const head = gitIn(root, 'rev-parse', 'HEAD').trim();
  const result = await follow(loadModule(root), quiet);
  assert.equal(result.status, 'done');
  assert.match(gitIn(root, 'log', '-1', '--pretty=%s'), /^i: record [0-9a-f]{7}/);
  assert.equal(gitIn(root, 'rev-parse', 'HEAD~1').trim(), head);
  assert.deepEqual(gitIn(root, 'show', '--name-only', '--pretty=format:', 'HEAD').trim().split('\n'), ['i/objects/shop/shipping.i', 'i/open.i']);
  assert.equal(gitIn(root, 'status', '--porcelain').trim(), 'M src/shipping.js');
  assert.deepEqual(pendingCommits(loadModule(root)), []);
  assert.match(gitIn(root, 'show', `${get(root, 'compiled')}:i/objects/shop/shipping.i`), /object shipping/);
});

test('the recorder skips a round while i/ holds edits nobody committed, and keeps the queue', async () => {
  const root = shop();
  commitCode(root);
  edit(root, 'i/objects/shop/cart.i', (s) => s.replace('10 items', '13 items'));
  assert.match(busy(loadModule(root)), /i\/ has changes/);
  const result = await follow(loadModule(root), quiet);
  assert.equal(result.status, 'skipped');
  assert.equal(pendingCommits(loadModule(root)).length, 1);
});

test('one recorder at a time, and a running compile makes it skip', async () => {
  const root = shop();
  commitCode(root);
  assert.equal(takeLock(root, 'run', { kind: 'compile' }), true);
  assert.equal((await follow(loadModule(root), quiet)).status, 'skipped');
  releaseLock(root, 'run');
  assert.equal(lockHolder(root, 'run'), null);
  assert.equal(takeLock(root, 'follow'), true);
  assert.equal((await follow(loadModule(root), quiet)).status, 'running');
  releaseLock(root, 'follow');
});

test('with Hermes, the recorder puts a task on the kanban board and the session finishes with i follow --finish', async () => {
  const root = shop({ background: 'hermes', hermesProfile: 'coder' });
  commitCode(root);
  const bin = fs.mkdtempSync(path.join(path.dirname(root), 'i-hermes-'));
  const argsFile = path.join(bin, 'args.json');
  fs.writeFileSync(path.join(bin, 'hermes'), `#!/usr/bin/env node\nrequire('fs').writeFileSync(${JSON.stringify(argsFile)}, JSON.stringify(process.argv.slice(2)));\nconsole.log('{"id":"t1"}');\n`);
  fs.chmodSync(path.join(bin, 'hermes'), 0o755);
  const savedPath = process.env.PATH;
  process.env.PATH = `${bin}:${savedPath}`;
  try {
    assert.equal((await follow(loadModule(root), quiet)).status, 'queued');
  } finally {
    process.env.PATH = savedPath;
  }
  const args = JSON.parse(fs.readFileSync(argsFile, 'utf8'));
  assert.deepEqual(args.slice(0, 2), ['kanban', 'create']);
  assert.equal(args[args.indexOf('--assignee') + 1], 'coder');
  assert.equal(args[args.indexOf('--workspace') + 1], `dir:${root}`);
  assert.match(args[args.indexOf('--body') + 1], /i follow --finish/);
  assert.match(read(root, 'i/compiler/03-record/output/sync.md'), /src\/cart.js/);
  // The Hermes session writes the .i files, then runs i follow --finish.
  edit(root, 'i/objects/shop/cart.i', (s) => s.replace('10 items', '12 items'));
  assert.equal(finish(loadModule(root), () => {}).status, 'done');
  assert.match(gitIn(root, 'log', '-1', '--pretty=%s'), /^i: record/);
  assert.deepEqual(pendingCommits(loadModule(root)), []);
});

test('the post-commit hook starts the recorder in the background and returns at once', async () => {
  const root = shop();
  installHooks(root);
  fs.writeFileSync(path.join(root, '.git', 'hooks', 'post-commit'), read(root, '.git/hooks/post-commit').replace(/^i status/m, `node ${BIN} status`).replace(/\ni status/, `\nnode ${BIN} status`));
  gitIn(root, 'add', '-A');
  gitIn(root, 'commit', '-qm', 'i hooks');
  edit(root, 'src/cart.js', (s) => s.replace('MAX_ITEMS = 10', 'MAX_ITEMS = 14'));
  process.env.I_FOLLOW_QUIET_MS = '500';
  const started = Date.now();
  try {
    gitIn(root, 'commit', '-qam', 'raise the limit');
  } finally {
    delete process.env.I_FOLLOW_QUIET_MS;
  }
  assert.ok(Date.now() - started < 3000, 'the hook returned at once');
  for (let i = 0; i < 100 && !/^i: record/.test(gitIn(root, 'log', '-1', '--pretty=%s')); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.match(gitIn(root, 'log', '-1', '--pretty=%s'), /^i: record/);
  assert.equal(gitIn(root, 'status', '--porcelain').trim(), '');
});
