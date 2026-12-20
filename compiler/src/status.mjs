/**
 * `i status` shows what is out of line between the code and i. The command reads
 * git and the `.i` files only, and no model runs.
 */

import fs from 'node:fs';
import path from 'node:path';
import { diffModule, hasWork } from './diff.mjs';
import { nameOf, parseObject } from './parse.mjs';
import { codePaths, listIFiles, outputDir } from './project.mjs';
import { git, gitTop, isGit, resolveBase } from './snapshot.mjs';

const SOURCE = /\.(m?[jt]sx?|cjs|py|go|rs|rb|java|kts?|swift|c|cc|cpp|h|hpp|cs|php|vue|svelte|astro|sh|sql|css|scss|html?|dart|exs?|lua|zig|scala|clj|toml|ya?ml|json)$/i;
const SKIP = [
  /(^|\/)(node_modules|dist|build|out|coverage|vendor|third_party|\.next|\.nuxt|\.turbo|\.cache|\.git|\.i)\//,
  /(^|\/)(test|tests|__tests__|e2e|fixtures|__mocks__|testdata)\//,
  /\.(test|spec|e2e)\.[a-z]+$/i,
  /_test\.go$/,
  /(^|\/)(package-lock|pnpm-lock|yarn\.lock|bun\.lockb|Cargo\.lock|go\.sum|composer\.lock|poetry\.lock)/,
  /(^|\/)(tsconfig|jsconfig|eslint|prettier|vitest|jest|babel|postcss|tailwind|vite|next|turbo|playwright)[^/]*\.(json|[cm]?[jt]s)$/,
  /(^|\/)\.[^/]+(\/|$)/,
  /^\.github\//,
  /(^|\/)(package|composer|deno|bunfig|app|manifest)\.json$/,
  /(^|\/)(Cargo|pyproject|netlify|wrangler)\.toml$/,
  /(^|\/)(go\.mod|requirements[^/]*\.txt)$/,
  /^i\//,
];

function tryGit(root, args) {
  try {
    return git(root, args).trim();
  } catch {
    return '';
  }
}

/** ignorePatterns returns the sync-ignore patterns of the module. Each line holds one path prefix or `*.ext`. */
function ignorePatterns(module) {
  const file = path.join(module.compilerDir, 'sync-ignore');
  if (!fs.existsSync(file)) {
    return [];
  }
  return fs.readFileSync(file, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

function ignored(file, patterns) {
  return patterns.some((p) => (p.startsWith('*.') ? file.endsWith(p.slice(1)) : file === p || file.startsWith(p.endsWith('/') ? p : `${p}/`)));
}

export function isSource(file, patterns = []) {
  return SOURCE.test(file) && !SKIP.some((re) => re.test(file)) && !ignored(file, patterns);
}

/** localProducts returns the products that this repository holds, according to the Products table and the git remote. */
export function localProducts(module) {
  if (module.config.product) {
    return new Set([].concat(module.config.product));
  }
  const all = module.products.map((row) => row.product).filter(Boolean);
  if (all.length <= 1) {
    return new Set(all);
  }
  const remote = tryGit(module.root, ['remote', 'get-url', 'origin']).replace(/\.git$/, '');
  const mine = module.products.filter((row) => row.repository && remote.endsWith(row.repository)).map((row) => row.product);
  return new Set(mine.length ? mine : all);
}

/**
 * coverage returns who covers which code. It lists every `code` line and every
 * code folder of the Objects table as `{ object, file, path, symbol }` entries,
 * with paths relative to this repository.
 */
export function coverage(module) {
  const mine = localProducts(module);
  const entries = [];
  const keep = (product) => !product || mine.size === 0 || mine.has(product);
  for (const relative of listIFiles(module.objectsDir)) {
    const file = `i/objects/${relative}`;
    const parsed = parseObject(fs.readFileSync(path.join(module.root, file), 'utf8'));
    const walk = (blocks) => {
      for (const block of blocks) {
        if (block.keyword === 'code' && block.text !== 'none' && !block.text.startsWith('database ')) {
          const [where, symbol] = block.text.split(/\s+/);
          const colon = where.indexOf(':');
          const product = colon > 0 ? where.slice(0, colon) : null;
          if (keep(product)) {
            entries.push({ object: parsed.name, file, path: colon > 0 ? where.slice(colon + 1) : where, symbol: symbol ?? null, line: block.number });
          }
        }
        walk(block.children);
      }
    };
    walk(parsed.blocks);
  }
  for (const row of module.objects) {
    for (const item of codePaths(row)) {
      if (keep(item.product)) {
        entries.push({ object: row.object, file: row.file ? `i/${row.file}` : null, path: item.path, symbol: null, line: null });
      }
    }
  }
  return entries;
}

function covers(entry, file) {
  const p = entry.path.replace(/^\.\//, '');
  return file === p || (p.endsWith('/') ? file.startsWith(p) : file.startsWith(`${p}/`));
}

/** objectsFor returns the objects that cover a file. */
export function objectsFor(entries, file) {
  return [...new Map(entries.filter((e) => covers(e, file)).map((e) => [e.object, e])).values()];
}

/** workingFiles lists every file of the working folder that git would keep. The paths are relative to the project root. */
function workingFiles(root) {
  const top = gitTop(root);
  const prefix = path.relative(top, root).split(path.sep).join('/');
  return tryGit(root, ['ls-files', '-co', '--exclude-standard', '--', '.'])
    .split('\n').filter(Boolean)
    .map((f) => (prefix ? path.posix.relative(prefix, f) : f))
    .filter((f) => fs.existsSync(path.join(root, f)));
}

/** unsavedFiles lists the files changed in the working folder against HEAD, including unsaved and untracked ones. */
export function unsavedFiles(root) {
  const changed = tryGit(root, ['diff', '--name-only', 'HEAD', '--', '.']).split('\n');
  const untracked = tryGit(root, ['ls-files', '-o', '--exclude-standard', '--', '.']).split('\n');
  const top = gitTop(root);
  const prefix = path.relative(top, root).split(path.sep).join('/');
  return [...new Set([...changed, ...untracked])].filter(Boolean).map((f) => (prefix && !f.startsWith('..') ? path.posix.relative(prefix, f) : f));
}

function filesOfCommit(root, sha) {
  return tryGit(root, ['show', '--name-only', '--pretty=format:', sha, '--', '.']).split('\n').filter(Boolean);
}

/**
 * needs splits a set of changed files into code that needs its `.i` file and
 * code that no object covers. A covering object whose `.i` file is in the same
 * set counts as recorded.
 */
export function needs(module, entries, files) {
  const patterns = ignorePatterns(module);
  const iFiles = new Set(files.filter((f) => f.startsWith('i/')));
  const stale = new Map();
  const uncovered = [];
  for (const file of files) {
    if (!isSource(file, patterns)) {
      continue;
    }
    const owners = objectsFor(entries, file);
    if (!owners.length) {
      uncovered.push(file);
      continue;
    }
    for (const owner of owners) {
      if (!owner.file || !iFiles.has(owner.file)) {
        const list = stale.get(owner.object) ?? { object: owner.object, file: owner.file, code: [] };
        list.code.push(file);
        stale.set(owner.object, list);
      }
    }
  }
  return { stale: [...stale.values()], uncovered };
}

/** drift returns the `code` lines that point at a file or a symbol that is gone. */
export function drift(module, entries) {
  const out = [];
  for (const entry of entries) {
    if (!entry.line) {
      continue;
    }
    const full = path.join(module.root, entry.path);
    if (!fs.existsSync(full)) {
      out.push({ ...entry, problem: 'file is gone' });
    } else if (entry.symbol && fs.statSync(full).isFile() && !fs.readFileSync(full, 'utf8').includes(entry.symbol)) {
      out.push({ ...entry, problem: `symbol ${entry.symbol} is gone` });
    }
  }
  return out;
}

export function pendingFile(module) {
  return path.join(outputDir(module, '03-record'), 'pending.md');
}

/** pendingCommits returns the commits waiting in the record queue as `{ sha, subject }`. */
export function pendingCommits(module) {
  const file = pendingFile(module);
  if (!fs.existsSync(file)) {
    return [];
  }
  return fs.readFileSync(file, 'utf8').split('\n')
    .map((line) => line.match(/^- ([0-9a-f]{7,40}) (.*)$/))
    .filter(Boolean)
    .map(([, sha, subject]) => ({ sha, subject }));
}

/** The post-commit hook adds a commit to the queue when it changed code and not its `.i` files. */
export function recordCommit(module, ref = 'HEAD') {
  const sha = tryGit(module.root, ['rev-parse', '--short', ref]);
  if (!sha) {
    return false;
  }
  const result = needs(module, coverage(module), filesOfCommit(module.root, sha));
  if (!result.stale.length && !result.uncovered.length) {
    return false;
  }
  const subject = tryGit(module.root, ['log', '-1', '--pretty=%s', sha]);
  const file = pendingFile(module);
  const head = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '# Commits that changed code without i\n\n`i sync` records them, then empties this list.\n\n';
  if (!pendingCommits(module).some((c) => c.sha === sha)) {
    fs.writeFileSync(file, `${head}- ${sha} ${subject}\n`);
  }
  return true;
}

export function clearPending(module, shas) {
  const keep = pendingCommits(module).filter((c) => !shas.includes(c.sha));
  const file = pendingFile(module);
  if (fs.existsSync(file)) {
    const head = '# Commits that changed code without i\n\n`i sync` records them, then empties this list.\n\n';
    fs.writeFileSync(file, `${head}${keep.map((c) => `- ${c.sha} ${c.subject}\n`).join('')}`);
  }
}

/**
 * status returns the full status of a module.
 * @param {Object} module
 * @param {Object} [options]
 * @param {string} [options.since]   a commit: the work after it counts as unrecorded
 * @param {string[]} [options.paths] limit to these folders or files
 */
export function status(module, options = {}) {
  const root = module.root;
  const entries = coverage(module);
  const patterns = ignorePatterns(module);
  const within = (file) => !options.paths?.length || options.paths.some((p) => file === p || file.startsWith(p.endsWith('/') ? p : `${p}/`));
  const git_ = isGit(root);

  const sourceFiles = git_ ? workingFiles(root).filter((f) => isSource(f, patterns) && within(f)) : [];
  const uncovered = sourceFiles.filter((f) => !objectsFor(entries, f).length);

  const commits = [];
  const fromQueue = pendingCommits(module);
  const range = options.since ? tryGit(root, ['rev-list', '--reverse', `${options.since}..HEAD`, '--', '.']).split('\n').filter(Boolean) : [];
  for (const sha of [...new Set([...fromQueue.map((c) => c.sha), ...range])]) {
    const files = filesOfCommit(root, sha).filter(within);
    const result = needs(module, entries, files);
    if (result.stale.length || result.uncovered.length) {
      commits.push({ sha: sha.slice(0, 9), subject: tryGit(root, ['log', '-1', '--pretty=%s', sha]), ...result });
    }
  }

  const unsaved = git_ ? needs(module, entries, unsavedFiles(root).filter(within)) : { stale: [], uncovered: [] };
  const drifted = drift(module, entries).filter((d) => within(d.path));

  let notCompiled = false;
  try {
    notCompiled = hasWork(diffModule(module, resolveBase(root, 'compiled')));
  } catch {
    notCompiled = false;
  }

  return { uncovered, commits, unsaved, drift: drifted, notCompiled, sourceCount: sourceFiles.length };
}

export function isClean(result) {
  return !result.uncovered.length && !result.commits.length && !result.unsaved.stale.length
    && !result.unsaved.uncovered.length && !result.drift.length && !result.notCompiled;
}

export function renderStatus(result, i = 'i') {
  const out = [];
  if (isClean(result)) {
    return `i is in line with the code (${result.sourceCount} source files covered).\n`;
  }
  if (result.notCompiled) {
    out.push(`The .i files changed since the last compile. Run \`${i} compile\` to implement them.`, '');
  }
  if (result.uncovered.length) {
    out.push(`${result.uncovered.length} of ${result.sourceCount} source files have no object:`, ...result.uncovered.slice(0, 40).map((f) => `  ${f}`));
    if (result.uncovered.length > 40) {
      out.push(`  and ${result.uncovered.length - 40} more`);
    }
    out.push('');
  }
  const describe = (r) => [
    ...r.stale.map((s) => `  ${s.file ?? s.object}: ${s.code.join(', ')}`),
    ...(r.uncovered.length ? [`  no object yet: ${r.uncovered.join(', ')}`] : []),
  ];
  if (result.unsaved.stale.length || result.unsaved.uncovered.length) {
    out.push('Unsaved code changes whose .i files did not change:', ...describe(result.unsaved), '');
  }
  for (const commit of result.commits) {
    out.push(`Commit ${commit.sha} ${commit.subject}:`, ...describe(commit), '');
  }
  if (result.drift.length) {
    out.push('Code lines that point at code that is gone:', ...result.drift.map((d) => `  ${d.file}:${d.line} ${d.path}${d.symbol ? ` ${d.symbol}` : ''}: ${d.problem}`), '');
  }
  out.push(`Run \`${i} sync\` to bring i up to the code.`);
  return `${out.join('\n')}\n`;
}

/** stagedCheck checks a commit about to be made by comparing staged code with staged `.i` files. */
export function stagedCheck(module) {
  const top = gitTop(module.root);
  const prefix = path.relative(top, module.root).split(path.sep).join('/');
  const files = tryGit(module.root, ['diff', '--cached', '--name-only', '--', '.']).split('\n').filter(Boolean)
    .map((f) => (prefix ? path.posix.relative(prefix, f) : f));
  return needs(module, coverage(module), files);
}

export { nameOf };
