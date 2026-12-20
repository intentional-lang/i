// This file is a harness for the tests. It reads the stage from its prompt
// and, with no model, does what an agent would do in the shop fixture.

import fs from 'node:fs';
import path from 'node:path';

const prompt = process.argv[2] ?? '';
const root = process.cwd();
const write = (file, content) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), content);
};
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

console.log(JSON.stringify({ type: 'text', text: `fake agent got: ${prompt.slice(0, 60)}` }));

if (prompt.includes('02-implement')) {
  write('src/cart.js', read('src/cart.js').replace('MAX_ITEMS = 10', 'MAX_ITEMS = 20'));
  write('i/compiler/02-implement/output/plan.md', '## Changes\n\nMAX_ITEMS is 20.\n');
  write('i/compiler/02-implement/output/done.json', JSON.stringify({ status: 'done', summary: 'MAX_ITEMS is 20' }));
} else if (prompt.includes('check.md')) {
  write('i/objects/shop/cart.i', read('i/objects/shop/cart.i').replace('  bogus line\n', ''));
  write('i/compiler/03-record/output/done.json', JSON.stringify({ status: 'done', summary: 'fixed the check' }));
} else if (prompt.includes('sync case')) {
  write('i/objects/shop/shipping.i', `object shipping
  is the price of delivery
  code shop:src/shipping.js shippingCost

  behaviour free-shipping
    when the total reaches 50
    then the customer pays no delivery
    proof none no test covers it
    state coded 2026-12-20
    origin commit shop@1234567 2026-12-20
`);
  write('i/compiler/03-record/output/done.json', JSON.stringify({ status: 'done', summary: 'described shipping' }));
} else if (prompt.includes('03-record')) {
  const broken = process.env.FAKE_BREAK_ONCE === '1' ? '  bogus line\n' : '';
  write('i/objects/shop/cart.i', read('i/objects/shop/cart.i').replace('state coded 2026-12-20\n', `state coded 2026-12-21\n    origin session fake @session 2026-12-21\n${broken}`));
  write('i/compiler/03-record/output/done.json', JSON.stringify({ status: 'done', summary: 'recorded' }));
}
