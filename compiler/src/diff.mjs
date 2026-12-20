/**
 * Stage 01 finds what the user changed in i, block by block. No model runs here.
 * Lines the user owns make a change to implement; a change to the machine
 * lines alone (`code`, `proof`, `state`, `origin`) is drift.
 */

import fs from 'node:fs';
import path from 'node:path';
import { identity, isMachine, nameOf, parseObject, render } from './parse.mjs';
import { listIFiles } from './project.mjs';
import { listAt, readAt } from './snapshot.mjs';

const OBJECTS = 'i/objects';

/** keyed returns a list of lines keyed by identity. A repeated key gets a number, so two equal rules stay two blocks. */
function keyed(blocks) {
  const seen = new Map();
  const out = new Map();
  for (const block of blocks) {
    const base = identity(block);
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    out.set(count === 1 ? base : `${base} #${count}`, block);
  }
  return out;
}

// An empty `answer` line is a slot the compiler wrote under an open question; it asks for nothing.
const withoutEmptyAnswers = (text) => text.split('\n').filter((line) => !/^\s*answer:?\s*$/.test(line)).join('\n');
const owned = (block) => [
  ...(isMachine(block.keyword) ? [] : [`${block.keyword} ${block.text}`]),
  ...block.children.filter((child) => !isMachine(child.keyword)).map((child) => withoutEmptyAnswers(render(child))).filter(Boolean),
];
const machine = (block) => [
  ...(isMachine(block.keyword) ? [`${block.keyword} ${block.text}`] : []),
  ...block.children.filter((child) => isMachine(child.keyword)).map((child) => render(child)),
];

function sameList(a, b) {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

/** typedMachine returns the machine lines of `block` that `old` did not hold: lines a person typed, which nothing has checked. */
const typedMachine = (old, block) => {
  const known = old ? machine(old) : [];
  return machine(block).filter((line) => !known.includes(line));
};

function lineDelta(before, after) {
  const removed = before.filter((line) => !after.includes(line));
  const added = after.filter((line) => !before.includes(line));
  return { removed, added };
}

/** compareObject returns the `{ changes, drift }` between two versions of one object file. */
export function compareObject(beforeSource, afterSource) {
  const before = beforeSource ? parseObject(beforeSource) : null;
  const after = afterSource ? parseObject(afterSource) : null;
  const a = keyed(before?.blocks ?? []);
  const b = keyed(after?.blocks ?? []);
  const changes = [];
  const drift = [];
  if (before && after && before.name !== after.name) {
    changes.push({ kind: 'renamed', key: `object ${after.name}`, before: [`object ${before.name}`], after: [`object ${after.name}`] });
  }
  for (const [key, block] of b) {
    const old = a.get(key);
    if (!old) {
      if (isMachine(block.keyword)) {
        drift.push({ key, before: [], after: [render(block)] });
      } else {
        changes.push({ kind: 'added', key, block, before: [], after: render(block).split('\n'), typed: typedMachine(null, block) });
      }
      continue;
    }
    if (!sameList(owned(old), owned(block))) {
      changes.push({ kind: 'changed', key, block, old, before: render(old).split('\n'), after: render(block).split('\n'), delta: lineDelta(owned(old), owned(block)), typed: typedMachine(old, block) });
    } else if (!sameList(machine(old), machine(block))) {
      drift.push({ key, before: machine(old), after: machine(block) });
    }
  }
  for (const [key, block] of a) {
    if (!b.has(key)) {
      if (isMachine(block.keyword)) {
        drift.push({ key, before: [render(block)], after: [] });
      } else {
        changes.push({ kind: 'removed', key, block, before: render(block).split('\n'), after: [] });
      }
    }
  }
  return { changes, drift, name: after?.name ?? before?.name ?? null, parsed: after ?? before };
}

/** codeLines returns the `code` lines of an object and its behaviours as they are written. */
export function codeLines(parsed, behaviourNames = null) {
  const out = [];
  for (const block of parsed?.blocks ?? []) {
    if (block.keyword === 'code') {
      out.push(block.text);
    }
    if (block.keyword === 'behaviour' && (!behaviourNames || behaviourNames.has(nameOf(block)))) {
      out.push(...block.children.filter((child) => child.keyword === 'code').map((child) => child.text));
    }
  }
  return [...new Set(out)];
}

export function usesOf(parsed) {
  return (parsed?.blocks ?? []).filter((block) => block.keyword === 'uses').map((block) => nameOf(block));
}

/**
 * diffModule runs stage 01 over a module.
 * @param {Object} module   from loadModule
 * @param {string|null} baseId  a snapshot or commit; null when nothing came before
 * @param {Object} [options]
 * @param {boolean} [options.fromCode]  compare every object with its code instead of with a base
 */
export function diffModule(module, baseId, options = {}) {
  const root = module.root;
  const nowFiles = listIFiles(module.objectsDir).map((file) => `${OBJECTS}/${file}`);
  if (options.fromCode) {
    const objects = nowFiles.map((file) => {
      const parsed = parseObject(fs.readFileSync(path.join(root, file), 'utf8'));
      return { file, name: parsed.name, status: 'compare', changes: [], drift: [], code: codeLines(parsed), uses: usesOf(parsed) };
    });
    return { base: 'code', objects };
  }
  const baseFiles = listAt(root, baseId, OBJECTS).filter((file) => file.endsWith('.i'));
  const all = [...new Set([...baseFiles, ...nowFiles])].sort();
  const objects = [];
  for (const file of all) {
    const beforeSource = readAt(root, baseId, file);
    const full = path.join(root, file);
    const afterSource = fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
    if (beforeSource === afterSource) {
      continue;
    }
    const result = compareObject(beforeSource, afterSource);
    if (!result.changes.length && !result.drift.length) {
      continue;
    }
    const status = !beforeSource ? 'added' : !afterSource ? 'deleted' : 'changed';
    const touched = new Set(result.changes.filter((c) => c.block?.keyword === 'behaviour').map((c) => nameOf(c.block)));
    const objectLevel = result.changes.some((c) => c.block?.keyword !== 'behaviour');
    const beforeParsed = beforeSource ? parseObject(beforeSource) : null;
    objects.push({
      file,
      name: result.name,
      status,
      changes: result.changes,
      drift: result.drift,
      code: [...new Set([
        ...codeLines(result.parsed, objectLevel ? null : touched),
        ...codeLines(beforeParsed, objectLevel ? null : touched),
      ])],
      uses: usesOf(result.parsed),
    });
  }
  return { base: baseId, objects };
}

/** fileOf finds an object's file in the Objects table or by searching the folder. */
function fileOf(module, name) {
  const row = module.objects.find((r) => r.object === name);
  if (row?.file) {
    return `i/${row.file}`;
  }
  const match = listIFiles(module.objectsDir).find((file) => path.basename(file, '.i') === name);
  return match ? `${OBJECTS}/${match}` : null;
}

/** renderDiff writes the text of `diff.md`, which is the output of stage 01. */
export function renderDiff(module, result) {
  const out = ['# Diff', ''];
  if (result.base === 'code') {
    out.push('Base: the code. No earlier i is compared. Compare each object below with the code it names, and implement every difference: the i is right, the code follows.', '');
  } else {
    out.push(`Base: ${result.base ?? 'nothing (every object is new)'}`, '');
  }
  const changed = result.objects.filter((o) => o.changes.length || o.status === 'compare');
  const drifted = result.objects.filter((o) => o.drift.length);
  if (!changed.length && !drifted.length) {
    out.push('No change to implement.');
    return `${out.join('\n')}\n`;
  }
  for (const object of changed) {
    out.push(`## ${object.name ?? path.basename(object.file, '.i')} (${object.status})`, '', `File: \`${object.file}\``, '');
    for (const change of object.changes) {
      out.push(`### ${change.kind}: ${change.key}`, '');
      if (change.before.length) {
        out.push('Before:', '', '```i', ...change.before, '```', '');
      }
      const typed = change.typed ?? [];
      const after = change.after.filter((line) => !typed.includes(line.trim()));
      if (after.length) {
        out.push('After:', '', '```i', ...after, '```', '');
      }
      if (typed.length) {
        out.push('Machine lines typed with this edit. Nothing has checked them, so they may name code, tests or commits that do not exist. Ignore them: stage 03 writes these lines from the code.', '', '```i', ...typed, '```', '');
      }
    }
    if (object.code.length) {
      out.push('Code to read:', '', ...object.code.map((line) => `- \`${line}\``), '');
    }
    if (object.uses.length) {
      out.push('Objects it uses:', '', ...object.uses.map((name) => `- ${name}${fileOf(module, name) ? `: \`${fileOf(module, name)}\`` : ''}`), '');
    }
  }
  if (drifted.length) {
    out.push('## Drift', '', 'Machine lines changed with no change to the lines people own. Nothing to implement; stage 03 checks them against the code.', '');
    for (const object of drifted) {
      for (const item of object.drift) {
        out.push(`- \`${object.file}\` ${item.key}: ${item.before.join(' / ') || '(none)'} -> ${item.after.join(' / ') || '(none)'}`);
      }
    }
    out.push('');
  }
  return `${out.join('\n')}\n`;
}

export function hasWork(result) {
  return result.objects.some((o) => o.changes.length || o.status === 'compare');
}
