// Builds the npm package `intentional-lang`, which installs the `i` command, in
// packaging/npm/dist/intentional-lang. The package has the layout of the VS Code
// extension: the compiler under compiler/, and next to it the spec and the cheat
// sheets that `i init` copies into each project. The version is the compiler's.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const out = path.join(here, 'dist', 'intentional-lang');
const compiler = JSON.parse(fs.readFileSync(path.join(root, 'compiler', 'package.json'), 'utf8'));

fs.rmSync(out, { recursive: true, force: true });
for (const [from, to] of [
  ['compiler/bin', 'compiler/bin'],
  ['compiler/src', 'compiler/src'],
  ['compiler/templates', 'compiler/templates'],
  ['spec', 'spec'],
  ['docs/cheatsheet.md', 'docs/cheatsheet.md'],
  ['docs/cheatsheet.html', 'docs/cheatsheet.html'],
  ['LICENSE', 'LICENSE'],
  ['packaging/npm/README.md', 'README.md'],
]) {
  fs.cpSync(path.join(root, from), path.join(out, to), { recursive: true });
}

const manifest = {
  name: 'intentional-lang',
  version: compiler.version,
  description: 'The i command. i, short for intentional, is a very very high level programming language: edit .i files, run i compile, and an agent of any harness and any model changes the code to match.',
  keywords: ['i', 'intentional', 'programming-language', 'specification', 'llm', 'ai-agents', 'claude-code', 'codex', 'kimi', 'opencode', 'cli'],
  homepage: 'https://github.com/intentional-lang/i#readme',
  repository: { type: 'git', url: 'git+https://github.com/intentional-lang/i.git', directory: 'packaging/npm' },
  bugs: { url: 'https://github.com/intentional-lang/i/issues' },
  license: compiler.license,
  type: 'module',
  bin: { i: 'compiler/bin/i.mjs' },
  files: ['compiler', 'spec', 'docs'],
  engines: compiler.engines,
};
fs.writeFileSync(path.join(out, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`built ${path.relative(root, out)} at ${manifest.version}`);
