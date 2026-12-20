// Renders i snippets to coloured SVG images that GitHub can display, and
// writes them into Markdown files between snippet markers.
//
// Usage: cd editors && npm install && node render.mjs
//
// A Markdown file marks a snippet with two lines:
//   <!-- i:lock-screen -->
//   <!-- /i -->
// The script reads docs/snippets/lock-screen.i, writes
// docs/images/lock-screen-dark.svg and docs/images/lock-screen-light.svg,
// and puts between the markers a <picture> that follows the reader's theme,
// followed by the snippet as plain text for copying.

import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createHighlighter } from "shiki";

const editors = dirname(fileURLToPath(import.meta.url));
const root = join(editors, "..");
const snippets = join(root, "docs", "snippets");
const images = join(root, "docs", "images");
const pages = ["README.md", "docs/guide.md", "docs/colours.md"];

const load = (p) => JSON.parse(readFileSync(join(editors, p), "utf8"));
const themes = { dark: load("themes/i-dark.json"), light: load("themes/i-light.json") };
const grammar = { ...load("i.tmLanguage.json"), name: "i" };
const hl = await createHighlighter({ langs: [grammar], themes: Object.values(themes) });

const FONT = 14;
const CHAR = FONT * 0.6;
const LINE = 21;
const PAD = 20;
const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function svg(code, theme) {
  const t = themes[theme];
  const lines = hl.codeToTokens(code, { lang: "i", theme: t.name }).tokens;
  const cols = Math.max(...code.split("\n").map((l) => l.length));
  const width = Math.ceil(PAD * 2 + cols * CHAR);
  const height = PAD * 2 + lines.length * LINE;
  const rows = lines.map((tokens, n) => {
    const spans = tokens.map((tok) => {
      const s = tok.fontStyle || 0;
      const attrs = [`fill="${tok.color || t.colors["editor.foreground"]}"`];
      if (s & 1) attrs.push('font-style="italic"');
      if (s & 2) attrs.push('font-weight="bold"');
      if (s & 4) attrs.push('text-decoration="underline"');
      return `<tspan ${attrs.join(" ")}>${escape(tok.content)}</tspan>`;
    });
    return `<text x="${PAD}" y="${PAD + (n + 1) * LINE - 6}" xml:space="preserve">${spans.join("")}</text>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="${FONT}">
<rect width="100%" height="100%" rx="8" fill="${t.colors["editor.background"]}"/>
${rows.join("\n")}
</svg>
`;
}

mkdirSync(images, { recursive: true });
const rendered = {};
for (const file of readdirSync(snippets).filter((f) => f.endsWith(".i"))) {
  const name = file.slice(0, -2);
  const code = readFileSync(join(snippets, file), "utf8").replace(/\n+$/, "");
  for (const theme of ["dark", "light"]) {
    writeFileSync(join(images, `${name}-${theme}.svg`), svg(code, theme));
  }
  rendered[name] = code;
}

for (const page of pages) {
  const path = join(root, page);
  const text = readFileSync(path, "utf8");
  const dir = relative(dirname(path), images) || ".";
  // Walk the lines. A marker inside a fenced code block is quoted text and stays
  // as it is; a marker outside one opens a block that runs to its closing marker.
  const lines = text.split("\n");
  const kept = [];
  let fenced = false;
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    const open = !fenced && line.match(/^<!-- i:([\w-]+) -->$/);
    if (!open) {
      if (line.startsWith("```")) fenced = !fenced;
      kept.push(line);
      continue;
    }
    const name = open[1];
    if (!(name in rendered)) throw new Error(`${page}: no snippet docs/snippets/${name}.i`);
    while (n < lines.length && lines[n] !== "<!-- /i -->") n++;
    if (n === lines.length) throw new Error(`${page}: marker i:${name} is never closed`);
    kept.push(`<!-- i:${name} -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="${dir}/${name}-dark.svg">
  <img alt="The i object ${name}, coloured" src="${dir}/${name}-light.svg">
</picture>

<details><summary>Plain text</summary>

\`\`\`
${rendered[name]}
\`\`\`

</details>
<!-- /i -->`);
  }
  const out = kept.join("\n");
  if (out !== text) writeFileSync(path, out);
}
console.log("rendered", Object.keys(rendered).join(", "));
