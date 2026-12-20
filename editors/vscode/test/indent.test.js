const test = require('node:test');
const assert = require('node:assert/strict');
const { targetIndent } = require('../indent');

const CART = [
  'object cart',
  '  is the basket a customer fills before paying',
  '  behaviour shows-the-total',
  '    when the customer opens the cart',
];

const at = (lines, typed) => targetIndent([...lines, typed], lines.length);

test('a keyword moves its line to the depth it takes', () => {
  assert.equal(at(CART, 'then '), 4);
  assert.equal(at(CART, '        then '), 4);
  assert.equal(at(CART, 'code '), 4);
  assert.equal(at(CART, '    behaviour '), 2);
  assert.equal(at(CART, '  object '), 0);
});

test('after a blank line, a line belongs to the object again', () => {
  assert.equal(at([...CART, ''], '    value '), 2);
  assert.equal(at([...CART, ''], 'when '), null);
});

test('under a task only the proof goes deeper', () => {
  const lines = ['object cart', '  task 2026-12-20 moved the carts'];
  assert.equal(at(lines, 'proof '), 4);
  assert.equal(at(lines, '    decision '), 2);
});

test('free text is left where the person put it', () => {
  assert.equal(at(CART, '      the rest of a sentence'), null);
});

test('an answer goes one level under the decision above it', () => {
  assert.equal(at(['object cart', '  decision 2026-12-20 owner: open, which currency'], 'answer: '), 4);
  assert.equal(at(['decision 2026-12-20 owner: open, which currency', '  note cart, objects/cart.i:4'], '    answer: '), 2);
});
