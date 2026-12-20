import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkModule, checkModules, formatProblems } from '../src/check.mjs';
import { writeOpen } from '../src/open.mjs';
import { compareObject, diffModule, hasWork, renderDiff } from '../src/diff.mjs';
import { parseObject, tree } from '../src/parse.mjs';
import { codePaths, loadModule, tableUnder } from '../src/project.mjs';
import { changedBetween, get, readAt, resolveBase, restore, take } from '../src/snapshot.mjs';
import { CART, edit, gitIn, makeShop, read } from './helpers.mjs';

const EXAMPLES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'examples', 'modules');

test('the parser nests lines by two spaces', () => {
  const roots = tree(CART);
  assert.equal(roots.length, 1);
  const object = parseObject(CART);
  assert.equal(object.name, 'cart');
  const behaviours = object.blocks.filter((b) => b.keyword === 'behaviour');
  assert.equal(behaviours.length, 2);
  assert.deepEqual(behaviours[0].children.map((c) => c.keyword), ['when', 'then', 'proof', 'state', 'origin']);
});

test('the routing tables read their rows and code paths', () => {
  const md = '## Objects\n\n| Object | File | Product | Code |\n|---|---|---|---|\n| a | objects/a.i | wallet, sdk | wallet: src/a/, src/b.ts; sdk: lib/ |\n';
  const [row] = tableUnder(md, 'Objects');
  assert.equal(row.object, 'a');
  assert.deepEqual(codePaths(row), [
    { product: 'wallet', path: 'src/a/' },
    { product: 'wallet', path: 'src/b.ts' },
    { product: 'sdk', path: 'lib/' },
  ]);
});

test('check accepts a clean object and reports each broken rule', () => {
  const root = makeShop();
  assert.deepEqual(checkModule(loadModule(root)).problems, []);
  edit(root, 'i/objects/shop/cart.i', (s) => `${s}\n  behaviour no-proof\n    when a thing \u2014 happens\n    then it shows\n   wobble odd\n  uses nothing-here\n`);
  const messages = checkModule(loadModule(root)).problems.map((p) => p.message).join('\n');
  assert.match(messages, /em or en dash/);
  assert.match(messages, /no-proof has 0 proof and 0 state/);
  assert.match(messages, /not a multiple of two spaces/);
  assert.match(messages, /unknown keyword "wobble"/);
  assert.match(messages, /uses nothing-here: no such object/);
  edit(root, 'i/objects/shop/cart.i', (s) => s.replace('  behaviour no-proof', '  decision 2026-12-20 codex: open, who picks the limit\n  decision 2026-12-20 owner: open, who picks the colour\n  behaviour no-proof'));
  const again = checkModule(loadModule(root)).problems.map((p) => p.message);
  assert.equal(again.filter((m) => /open question signed by the agent codex/.test(m)).length, 1);
});

test('check finds no problem in the example modules', { skip: !fs.existsSync(EXAMPLES) && 'the examples are private' }, () => {
  const result = checkModules(EXAMPLES);
  assert.deepEqual(result.problems, []);
  assert.ok(result.counts.behaviours > 300);
});

test('a changed value, an added behaviour and a removed one are changes; a state line alone is drift', () => {
  const after = CART
    .replace('value MAX_ITEMS 10 items', 'value MAX_ITEMS 20 items')
    .replace('    state coded 2026-12-20\n    origin commit shop@1234567 2026-12-20\n\n  behaviour shows-the-total', '    state merged shop#4 2026-12-21\n    origin commit shop@1234567 2026-12-20\n\n  behaviour shows-the-total')
    .replace(/\n  behaviour shows-the-total[\s\S]*$/, '\n  behaviour empties-the-cart\n    when the customer empties the cart\n    then the total is 0\n');
  const result = compareObject(CART, after);
  const kinds = result.changes.map((c) => `${c.kind} ${c.key}`).sort();
  assert.deepEqual(kinds, ['added behaviour empties-the-cart', 'changed value MAX_ITEMS', 'removed behaviour shows-the-total']);
  assert.deepEqual(result.drift.map((d) => d.key), ['behaviour refuses-a-full-cart']);
});

test('machine lines typed with a new behaviour are set apart in the diff, not given as fact', () => {
  const root = makeShop();
  const module = loadModule(root);
  edit(root, 'i/objects/shop/cart.i', (s) => `${s}\n  behaviour allows-removing-items\n    when the customer removes an item\n    then the item is no longer in the cart\n    code shop:src/cart.js removeItem\n    state coded 2026-12-20\n`);
  const md = renderDiff(module, diffModule(module, resolveBase(root, 'compiled')));
  const [after, typed] = md.split('Machine lines typed with this edit');
  assert.match(after, /then the item is no longer in the cart/);
  assert.doesNotMatch(after, /removeItem/);
  assert.match(typed, /code shop:src\/cart.js removeItem\nstate coded 2026-12-20/);
});

test('stage 01 reads unsaved edits against the last commit and names the code to read', () => {
  const root = makeShop();
  const module = loadModule(root);
  assert.equal(hasWork(diffModule(module, resolveBase(root, 'compiled'))), false);
  edit(root, 'i/objects/shop/cart.i', (s) => s.replace('10 items', '20 items'));
  const result = diffModule(module, resolveBase(root, 'compiled'));
  assert.equal(hasWork(result), true);
  const md = renderDiff(module, result);
  assert.match(md, /### changed: value MAX_ITEMS/);
  assert.match(md, /`shop:src\/cart.js addItem`/);
});

test('base code lists every object for comparison with its code', () => {
  const root = makeShop();
  const result = diffModule(loadModule(root), null, { fromCode: true });
  assert.equal(result.objects.length, 1);
  assert.match(renderDiff(loadModule(root), result), /the i is right, the code follows/);
});

test('snapshots keep unsaved and untracked work without touching the index or the branch', () => {
  const root = makeShop();
  edit(root, 'src/shipping.js', (s) => `${s}// unsaved\n`);
  edit(root, 'src/new.js', () => 'export const fresh = true;\n');
  gitIn(root, 'add', 'src/shipping.js');
  const indexBefore = gitIn(root, 'diff', '--cached', '--name-only');
  const headBefore = gitIn(root, 'rev-parse', 'HEAD');
  const id = take(root, 'before');
  assert.equal(gitIn(root, 'diff', '--cached', '--name-only'), indexBefore);
  assert.equal(gitIn(root, 'rev-parse', 'HEAD'), headBefore);
  assert.equal(get(root, 'before'), id);
  assert.match(readAt(root, id, 'src/new.js'), /fresh/);
  assert.match(readAt(root, id, 'src/shipping.js'), /unsaved/);
});

test('undo puts back the files an agent changed, added and deleted', () => {
  const root = makeShop();
  edit(root, 'src/shipping.js', (s) => `${s}// the person's own unsaved work\n`);
  take(root, 'before');
  edit(root, 'src/cart.js', (s) => s.replace('10', '20'));
  edit(root, 'src/added.js', () => 'x\n');
  fs.rmSync(path.join(root, 'test/cart.test.js'));
  const changes = restore(root, 'before');
  assert.equal(changes.length, 3);
  assert.match(read(root, 'src/cart.js'), /MAX_ITEMS = 10/);
  assert.equal(fs.existsSync(path.join(root, 'src/added.js')), false);
  assert.ok(fs.existsSync(path.join(root, 'test/cart.test.js')));
  assert.match(read(root, 'src/shipping.js'), /own unsaved work/);
});

test('each worktree keeps its own snapshots', () => {
  const root = makeShop();
  const other = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'i-wt-')));
  fs.rmSync(other, { recursive: true });
  gitIn(root, 'worktree', 'add', '-q', other, '-b', 'feature');
  edit(other, 'src/cart.js', (s) => s.replace('10', '30'));
  const a = take(root, 'compiled');
  const b = take(other, 'compiled');
  assert.notEqual(a, b);
  assert.equal(get(root, 'compiled'), a);
  assert.equal(get(other, 'compiled'), b);
  assert.deepEqual(changedBetween(other, a, b).map((c) => c.path), ['src/cart.js']);
});

test('a folder without git keeps copies', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'i-nogit-')));
  fs.writeFileSync(path.join(root, 'a.txt'), 'one');
  take(root, 'before');
  fs.writeFileSync(path.join(root, 'a.txt'), 'two');
  fs.writeFileSync(path.join(root, 'b.txt'), 'new');
  restore(root, 'before');
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'one');
  assert.equal(fs.existsSync(path.join(root, 'b.txt')), false);
});

test('an answer typed in i/open.i stays there until compile, then goes under its question', () => {
  const root = makeShop();
  edit(root, 'i/objects/shop/cart.i', (s) => s.replace('  value MAX_ITEMS', '  decision 2026-12-20 owner: open, which currency the prices are in\n  value MAX_ITEMS'));
  const module = loadModule(root);
  assert.equal(writeOpen(module).waiting, 1);
  assert.match(read(root, 'i/open.i'), /decision 2026-12-20 owner: open, which currency the prices are in\n  answer:\n  note cart, objects\/shop\/cart.i:4/);
  edit(root, 'i/open.i', (s) => s.replace('  answer:\n', '  answer: euros\n'));
  assert.equal(writeOpen(module).waiting, 0);
  assert.match(read(root, 'i/open.i'), /are in\n  answer: euros\n  note cart/);
  assert.doesNotMatch(read(root, 'i/objects/shop/cart.i'), /answer/);
  const { missed } = writeOpen(module, { apply: true });
  assert.deepEqual(missed, []);
  assert.match(read(root, 'i/objects/shop/cart.i'), /^  decision 2026-12-20 owner: open, which currency the prices are in\n    answer: euros\n  value MAX_ITEMS/m);
  assert.equal(checkModule(loadModule(root)).problems.length, 0);
});

test('an answer whose question is gone stays in i/open.i instead of being lost', () => {
  const root = makeShop();
  edit(root, 'i/objects/shop/cart.i', (s) => s.replace('  value MAX_ITEMS', '  decision 2026-12-20 owner: open, which currency\n  value MAX_ITEMS'));
  const module = loadModule(root);
  writeOpen(module);
  edit(root, 'i/open.i', (s) => s.replace('  answer:\n', '  answer: euros\n'));
  edit(root, 'i/objects/shop/cart.i', (s) => s.replace('which currency', 'which currency, euros or dollars'));
  const { missed } = writeOpen(module, { apply: true });
  assert.equal(missed.length, 1);
  assert.match(read(root, 'i/open.i'), /^decision 2026-12-20 owner: open, which currency\n  answer: euros\n  note this question is no longer/);
});

test('an answer line sits under an open decision', () => {
  const root = makeShop();
  edit(root, 'i/objects/shop/cart.i', (s) => s.replace('  value MAX_ITEMS', '  decision 2026-12-20 owner: prices are in euros\n    answer: euros\n  value MAX_ITEMS'));
  assert.match(formatProblems(checkModule(loadModule(root)).problems), /an answer sits right under the open decision/);
});

test('open questions get an empty answer line, which the diff does not count as a change', () => {
  const root = makeShop();
  edit(root, 'i/objects/shop/cart.i', (s) => s.replace('  value MAX_ITEMS', '  decision 2026-12-20 owner: open, which currency\n  value MAX_ITEMS'));
  gitIn(root, 'commit', '-qam', 'a question');
  const module = loadModule(root);
  writeOpen(module, { slots: true });
  assert.match(read(root, 'i/objects/shop/cart.i'), /which currency\n    answer:\n  value MAX_ITEMS/);
  assert.equal(hasWork(diffModule(module, resolveBase(root, 'HEAD'))), false);
  assert.equal(checkModule(loadModule(root)).problems.length, 0);
  edit(root, 'i/objects/shop/cart.i', (s) => s.replace('    answer:\n', '    answer: euros\n'));
  assert.equal(hasWork(diffModule(module, resolveBase(root, 'HEAD'))), true);
});

test('an answer written without its colon is reported', () => {
  const root = makeShop();
  edit(root, 'i/objects/shop/cart.i', (s) => s.replace('  value MAX_ITEMS', '  decision 2026-12-20 owner: open, which currency\n    answer euros\n  value MAX_ITEMS'));
  assert.match(formatProblems(checkModule(loadModule(root)).problems), /the answer keyword takes a colon/);
});

test('an answer written in the object file is not copied into i/open.i, so a settled question leaves nothing behind', () => {
  const root = makeShop();
  edit(root, 'i/objects/shop/cart.i', (s) => s.replace('  value MAX_ITEMS', '  decision 2026-12-20 owner: open, which currency\n    answer: euros\n  value MAX_ITEMS'));
  const module = loadModule(root);
  assert.equal(writeOpen(module).waiting, 0);
  assert.match(read(root, 'i/open.i'), /which currency\n  note answered in its file: euros; the next compile applies it\n  note cart/);
  assert.deepEqual(writeOpen(module, { apply: true }).missed, []);
  edit(root, 'i/objects/shop/cart.i', (s) => s.replace('owner: open, which currency\n    answer: euros', 'owner: prices are in euros'));
  writeOpen(module);
  assert.doesNotMatch(read(root, 'i/open.i'), /currency|no longer/);
});
