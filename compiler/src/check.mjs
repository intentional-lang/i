/**
 * `i check` checks the rules of the spec that a program can verify without
 * reading the meaning of a line. The LLM keeps the rest.
 */

import fs from 'node:fs';
import path from 'node:path';
import { ADAPTERS } from './harness/adapters.mjs';
import { lines, nameOf, parseObject } from './parse.mjs';
import { listIFiles } from './project.mjs';

const DASHES = /[\u2014\u2013]/;
const MAX_LINES = 200;

/**
 * checkModule returns the problems in the `.i` files of one module.
 * @param {Object} module          from loadModule, or `{ objectsDir, modulesReached, config }`
 * @param {Object} [options]
 * @param {Map<string, Set<string>>} [options.modules] object names of every module, for `uses <module>/<object>`
 * @param {string} [options.name]  this module's name in `options.modules`
 * @param {string[]} [options.only] files to check, relative to `objectsDir`; every file when absent
 */
export function checkModule(module, options = {}) {
  const files = listIFiles(module.objectsDir);
  const names = new Set(files.map((file) => path.basename(file, '.i')));
  const reached = new Set((module.modulesReached ?? []).map((row) => row.module).filter(Boolean));
  const privateNames = (module.config?.privateNames ?? []).filter(Boolean);
  const problems = [];
  const counts = { objects: 0, behaviours: 0, files: files.length };
  const only = options.only ? new Set(options.only) : null;

  for (const file of files) {
    if (only && !only.has(file)) {
      continue;
    }
    const full = path.join(module.objectsDir, file);
    const source = fs.readFileSync(full, 'utf8');
    const report = (line, message) => problems.push({ file, line, message });
    const total = source.split(/\r?\n/).length - (source.endsWith('\n') ? 1 : 0);
    if (total >= MAX_LINES) {
      report(null, `${total} lines; a file stays under ${MAX_LINES}, so split the object`);
    }

    const agents = new Set(['agent', ...Object.keys(ADAPTERS), ...Object.keys(module.config?.harnesses ?? {})]);
    let objectsInFile = 0;
    let behaviour = null;
    let decision = null;
    const closeBehaviour = () => {
      if (behaviour && (behaviour.proofs === 0 || behaviour.states === 0)) {
        report(behaviour.number, `behaviour ${behaviour.name} has ${behaviour.proofs} proof and ${behaviour.states} state lines; it needs at least one of each`);
      }
    };

    for (const line of lines(source)) {
      if (DASHES.test(line.raw)) {
        report(line.number, 'an em or en dash; use a comma, a colon or a new line');
      }
      if (line.indent % 2) {
        report(line.number, 'indentation is not a multiple of two spaces');
      }
      if (!line.known) {
        report(line.number, `unknown keyword "${line.keyword}"`);
        continue;
      }
      for (const privateName of privateNames) {
        if (line.text.toLowerCase().includes(privateName.toLowerCase())) {
          report(line.number, `a private name (${privateName}); i lines use product names from i/CONTEXT.md`);
        }
      }
      if (decision && line.indent <= decision.indent) {
        decision = null;
      }
      if (line.keyword === 'answer' && !line.colon) {
        report(line.number, 'the answer keyword takes a colon: answer: <your answer>');
      }
      if (line.keyword === 'answer' && !(decision?.open && line.indent === decision.indent + 2)) {
        report(line.number, 'an answer sits right under the open decision it answers');
      }
      if (line.keyword === 'decision') {
        decision = { indent: line.indent, open: /^\d{4}-\d{2}-\d{2}\s+[^:]+:\s*open\b/.test(line.text) };
        const signer = /^\d{4}-\d{2}-\d{2}\s+([\w-]+):\s*open\b/.exec(line.text)?.[1];
        if (signer && agents.has(signer.toLowerCase())) {
          report(line.number, `an open question signed by the agent ${signer}; the person who answers it signs it, as owner: open`);
        }
      }
      if (line.keyword === 'object') {
        objectsInFile += 1;
        counts.objects += 1;
        if (line.indent !== 0) {
          report(line.number, 'an object line starts at the left margin');
        }
        if (nameOf(line) !== path.basename(file, '.i')) {
          report(line.number, `object ${nameOf(line)} lives in ${path.basename(file)}; the file carries the object's name`);
        }
      } else if (line.indent === 0) {
        report(line.number, `${line.keyword} sits outside any object`);
      }
      if (line.keyword === 'behaviour') {
        closeBehaviour();
        behaviour = { name: nameOf(line), number: line.number, indent: line.indent, proofs: 0, states: 0 };
        counts.behaviours += 1;
      } else if (behaviour && line.indent <= behaviour.indent) {
        closeBehaviour();
        behaviour = null;
      } else if (behaviour && line.keyword === 'proof') {
        behaviour.proofs += 1;
      } else if (behaviour && line.keyword === 'state') {
        behaviour.states += 1;
      }
      if (line.keyword === 'uses') {
        const target = nameOf(line);
        const slash = target.lastIndexOf('/');
        const moduleName = slash === -1 ? null : target.slice(0, slash);
        const objectName = slash === -1 ? target : target.slice(slash + 1);
        const ok = moduleName === null || moduleName === options.name
          ? names.has(objectName)
          : options.modules?.has(moduleName)
            ? options.modules.get(moduleName).has(objectName)
            : reached.has(moduleName);
        if (!ok) {
          report(line.number, moduleName && !options.modules
            ? `uses ${target}: module ${moduleName} is not listed under "Modules reached" in i/CONTEXT.md`
            : `uses ${target}: no such object`);
        }
      }
    }
    closeBehaviour();
    if (objectsInFile !== 1) {
      report(null, `${objectsInFile} object lines; a file holds one object`);
    }
  }
  return { problems, counts };
}

/** checkModules returns the problems in a folder of example modules. Each module keeps its files in `<module>/i/objects/`. */
export function checkModules(dir, config = {}) {
  const modules = new Map();
  const entries = fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(dir, entry.name, 'i', 'objects')));
  for (const entry of entries) {
    const objectsDir = path.join(dir, entry.name, 'i', 'objects');
    modules.set(entry.name, new Set(listIFiles(objectsDir).map((file) => path.basename(file, '.i'))));
  }
  const problems = [];
  const counts = { modules: modules.size, objects: 0, behaviours: 0 };
  for (const name of modules.keys()) {
    const objectsDir = path.join(dir, name, 'i', 'objects');
    const result = checkModule({ objectsDir, config }, { modules, name });
    counts.objects += result.counts.objects;
    counts.behaviours += result.counts.behaviours;
    problems.push(...result.problems.map((problem) => ({ ...problem, file: `${name}/i/objects/${problem.file}` })));
  }
  return { problems, counts };
}

export function formatProblems(problems) {
  return problems.map((p) => `i/objects/${p.file}${p.line ? `:${p.line}` : ''}: ${p.message}`).join('\n');
}
