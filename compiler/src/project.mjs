/**
 * This file reads the i module of a project. It finds where `i/` is, then
 * reads its `.i` files, the tables of `i/CONTEXT.md` and the compiler
 * settings of `i/compiler/compiler.json`.
 */

import fs from 'node:fs';
import path from 'node:path';

export const STAGES = Object.freeze(['01-diff', '02-implement', '03-record']);

/** findRoot returns the project root above `start` that holds an `i/` folder, or null. */
export function findRoot(start = process.cwd()) {
  let dir = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(dir, 'i', 'CONTEXT.md')) || fs.existsSync(path.join(dir, 'i', 'objects'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return null;
    }
    dir = parent;
  }
}

/** listIFiles lists every `.i` file under a folder. Each path is relative to that folder and uses `/` separators. */
export function listIFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) {
    return out;
  }
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && !entry.name.startsWith('.')) {
          walk(full);
        }
      } else if (entry.name.endsWith('.i')) {
        out.push(path.relative(dir, full).split(path.sep).join('/'));
      }
    }
  };
  walk(dir);
  return out.sort();
}

/** tableUnder returns the rows of the markdown table under a `## heading`. Each row is an object keyed by the header cells. */
export function tableUnder(markdown, heading) {
  const linesOf = markdown.split(/\r?\n/);
  const start = linesOf.findIndex((line) => line.trim().toLowerCase() === `## ${heading}`.toLowerCase());
  if (start === -1) {
    return [];
  }
  const rows = [];
  let header = null;
  for (const line of linesOf.slice(start + 1)) {
    if (line.startsWith('## ')) {
      break;
    }
    if (!line.trim().startsWith('|')) {
      if (header) {
        break;
      }
      continue;
    }
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
    if (!header) {
      header = cells.map((cell) => cell.toLowerCase());
    } else if (!cells.every((cell) => /^:?-+:?$/.test(cell))) {
      rows.push(Object.fromEntries(header.map((key, index) => [key, cells[index] ?? ''])));
    }
  }
  return rows;
}

/**
 * codePaths returns the code paths of an Objects row as `{ product, path }` pairs.
 * A row reads `src/a/, src/b.ts`, or `wallet: src/a/; sdk: src/b/` for a module
 * over several repositories.
 */
export function codePaths(row) {
  const cell = row.code ?? '';
  if (!cell || cell === 'none') {
    return [];
  }
  const products = (row.product ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  const out = [];
  for (const group of cell.split(';')) {
    let product = products.length === 1 ? products[0] : null;
    let rest = group.trim();
    const named = rest.match(/^([a-z0-9][a-z0-9-]*):\s+(.*)$/);
    if (named) {
      product = named[1];
      rest = named[2];
    }
    for (const item of rest.split(',').map((p) => p.trim()).filter(Boolean)) {
      out.push({ product, path: item.replace(/^`|`$/g, '') });
    }
  }
  return out;
}

/** loadModule loads the module of a project root. */
export function loadModule(root) {
  const iDir = path.join(root, 'i');
  const contextPath = path.join(iDir, 'CONTEXT.md');
  const context = fs.existsSync(contextPath) ? fs.readFileSync(contextPath, 'utf8') : '';
  return {
    root,
    iDir,
    objectsDir: path.join(iDir, 'objects'),
    compilerDir: path.join(iDir, 'compiler'),
    context,
    products: tableUnder(context, 'Products'),
    modulesReached: tableUnder(context, 'Modules reached'),
    objects: tableUnder(context, 'Objects'),
    config: readConfig(root),
  };
}

export const DEFAULT_CONFIG = Object.freeze({
  harness: 'claude',
  model: null,
  base: 'compiled',
  hidden: false,
  strict: false,
  background: 'local',
  hermesProfile: 'default',
  privateNames: [],
  magpie: 'http://127.0.0.1:3425',
  harnesses: {},
});

export function readConfig(root) {
  const file = path.join(root, 'i', 'compiler', 'compiler.json');
  let own = {};
  if (fs.existsSync(file)) {
    try {
      own = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new Error(`i/compiler/compiler.json is not valid JSON: ${error.message}`);
    }
  }
  return { ...DEFAULT_CONFIG, ...own };
}

export function stageDir(module, stage) {
  return path.join(module.compilerDir, stage);
}

export function outputDir(module, stage) {
  const dir = path.join(stageDir(module, stage), 'output');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
