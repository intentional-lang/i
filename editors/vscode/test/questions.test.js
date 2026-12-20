const test = require('node:test');
const assert = require('node:assert/strict');
const { openAt } = require('../questions');

test('an open question is read with its role', () => {
  const open = openAt('    decision 2026-12-20 owner: open, which currency the prices are in');
  assert.deepEqual(open, { indent: '    ', role: 'owner', question: 'which currency the prices are in' });
});

test('a settled decision is not a question', () => {
  assert.equal(openAt('  decision 2026-12-20 owner: prices are in euros'), null);
  assert.equal(openAt('  decision 2026-12-20 owner: reopen the shop on sundays'), null);
});
