// This file holds the fixtures that the tests share: a small project with git, its code and its i.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CART = `object cart
  is the basket a customer fills before paying
  code shop:src/cart.js addItem
  value MAX_ITEMS 10 items in shop:src/cart.js

  behaviour refuses-a-full-cart
    when the customer adds an item to a cart that holds MAX_ITEMS items
    then the customer sees that the cart is full
    proof test test/cart.test.js "refuses an item past the limit"
    state coded 2026-12-20
    origin commit shop@1234567 2026-12-20

  behaviour shows-the-total
    when the customer opens the cart
    then the customer sees the sum of the prices
    code shop:src/cart.js total
    proof test test/cart.test.js "adds the prices"
    state coded 2026-12-20
    origin commit shop@1234567 2026-12-20
`;

export function sh(cwd, command, args) {
  return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

export function gitIn(cwd, ...args) {
  return sh(cwd, 'git', args);
}

/** makeShop creates a temporary project, which is a git repository with a cart module, its test, and i. */
export function makeShop({ withI = true } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'i-shop-')));
  const write = (file, content) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };
  write('package.json', '{ "name": "shop", "type": "module", "scripts": { "test": "node --test test/" } }\n');
  write('src/cart.js', `export const MAX_ITEMS = 10;

export function addItem(cart, item) {
  if (cart.items.length >= MAX_ITEMS) {
    throw new Error('the cart is full');
  }
  return { ...cart, items: [...cart.items, item] };
}

export function total(cart) {
  return cart.items.reduce((sum, item) => sum + item.price, 0);
}
`);
  write('src/shipping.js', 'export function shippingCost(total) {\n  return total >= 50 ? 0 : 5;\n}\n');
  write('test/cart.test.js', `import test from 'node:test';
import assert from 'node:assert/strict';
import { addItem, total, MAX_ITEMS } from '../src/cart.js';

test('refuses an item past the limit', () => {
  let cart = { items: [] };
  for (let i = 0; i < MAX_ITEMS; i += 1) cart = addItem(cart, { price: 1 });
  assert.throws(() => addItem(cart, { price: 1 }));
});

test('adds the prices', () => {
  assert.equal(total({ items: [{ price: 2 }, { price: 3 }] }), 5);
});
`);
  if (withI) {
    write('i/CONTEXT.md', '# shop: i routing\n\n## Products\n\n| Product | Repository |\n|---|---|\n| shop | acme/shop |\n\n## Objects\n\n| Object | File | Product | Code |\n|---|---|---|---|\n| cart | objects/shop/cart.i | shop | src/cart.js |\n');
    write('i/objects/shop/cart.i', CART);
  }
  gitIn(root, 'init', '-q', '-b', 'main');
  gitIn(root, 'config', 'user.email', 'test@example.com');
  gitIn(root, 'config', 'user.name', 'test');
  gitIn(root, 'add', '-A');
  gitIn(root, 'commit', '-qm', 'shop');
  return root;
}

export function edit(root, file, change) {
  const full = path.join(root, file);
  fs.writeFileSync(full, change(fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : ''));
}

export function read(root, file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}
