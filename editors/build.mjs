// build.mjs builds the editor files of i from palette.json and i.tmLanguage.json.
// Usage: node editors/build.mjs
// It writes the VS Code extension's grammar copy and colour defaults, and two
// TextMate themes (dark and light) that renderers such as Shiki can load.

import { readFileSync, writeFileSync, mkdirSync, copyFileSync, cpSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const palette = JSON.parse(readFileSync(join(here, "palette.json"), "utf8"));

const rules = (theme) =>
  palette.roles.map((r) => ({
    name: r.role,
    scope: r.scopes,
    settings: { foreground: r[theme], ...(r.style ? { fontStyle: r.style } : {}) },
  }));

// This loop writes the TextMate themes for renderers and previews.
mkdirSync(join(here, "themes"), { recursive: true });
for (const theme of ["dark", "light"]) {
  writeFileSync(
    join(here, "themes", `i-${theme}.json`),
    JSON.stringify(
      {
        name: `i ${theme}`,
        type: theme,
        colors: theme === "dark"
          ? { "editor.background": "#22272E", "editor.foreground": "#ADBAC7" }
          : { "editor.background": "#FFFFFF", "editor.foreground": "#1F2328" },
        tokenColors: rules(theme),
      },
      null,
      2,
    ) + "\n",
  );
}

// This block gives the VS Code extension the grammar copy and default colours for every theme.
const vscode = join(here, "vscode");
mkdirSync(join(vscode, "syntaxes"), { recursive: true });
copyFileSync(join(here, "i.tmLanguage.json"), join(vscode, "syntaxes", "i.tmLanguage.json"));
const pkgPath = join(vscode, "package.json");
const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
pkg.contributes.configurationDefaults = {
  "editor.tokenColorCustomizations": {
    "[*Dark*]": { textMateRules: rules("dark") },
    "[*Light*]": { textMateRules: rules("light") },
  },
  // i lines are sentences, so they wrap at the editor's width, and a wrapped line stays under its keyword.
  // i indents by two spaces, and typing a keyword moves its line to that keyword's depth.
  "[i]": {
    "editor.wordWrap": "on",
    "editor.wrappingIndent": "deepIndent",
    "editor.tabSize": 2,
    "editor.insertSpaces": true,
    "editor.detectIndentation": false,
    "editor.formatOnType": true,
  },
};
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");

// The extension ships the compiler, and the spec and cheat sheet it copies into projects.
for (const [from, to] of [["../compiler/bin", "compiler/bin"], ["../compiler/src", "compiler/src"], ["../compiler/templates", "compiler/templates"], ["../compiler/package.json", "compiler/package.json"], ["../spec", "spec"], ["../docs/cheatsheet.md", "docs/cheatsheet.md"], ["../docs/cheatsheet.html", "docs/cheatsheet.html"]]) {
  rmSync(join(vscode, to), { recursive: true, force: true });
  cpSync(join(here, from), join(vscode, to), { recursive: true });
}
console.log("built themes/i-dark.json, themes/i-light.json and vscode/, with the compiler");
