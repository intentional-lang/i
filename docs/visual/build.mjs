// This script builds the visual cheat sheet. It inlines the two fonts into
// cheatsheet.src.html, so docs/cheatsheet.html works as one file wherever
// `i init` copies it, and prints it to docs/cheatsheet.pdf when Chrome is installed.
//
//   node docs/visual/build.mjs

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const docs = path.dirname(here);
const htmlOut = path.join(docs, 'cheatsheet.html');
const pdfOut = path.join(docs, 'cheatsheet.pdf');

const source = fs.readFileSync(path.join(here, 'cheatsheet.src.html'), 'utf8');
const html = source.replace(/\{\{font:([a-z-]+)\}\}/g, (_, name) => {
  const font = fs.readFileSync(path.join(here, 'fonts', `${name}.woff2`));
  return `data:font/woff2;base64,${font.toString('base64')}`;
});
fs.writeFileSync(htmlOut, html);
console.log(`wrote ${path.relative(process.cwd(), htmlOut)}`);

const CHROMES = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const chrome = CHROMES.find((file) => fs.existsSync(file));
if (!chrome) {
  console.log('no Chrome found, so the PDF was not printed; set CHROME to its path');
  process.exit(0);
}
execFileSync(chrome, [
  '--headless=new',
  '--disable-gpu',
  '--no-pdf-header-footer',
  `--print-to-pdf=${pdfOut}`,
  pathToFileURL(htmlOut).href,
], { stdio: 'ignore' });
console.log(`wrote ${path.relative(process.cwd(), pdfOut)}`);
