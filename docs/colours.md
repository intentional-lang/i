# The colours of i

i colours a line by who wrote it and what it does, so a reader finds the intention, the open questions and the shipped work at a glance.

## Principles

1. Each group of keywords has one hue: structure is blue, behaviour is orange, knowledge is green.
2. Lines the user owns are bright. Lines the LLM owns (`code`, `proof`, `state`, `origin`) are grey, since a person reads them less often.
3. Inside any line, three colours carry a status. Amber marks what is open, unconfirmed or in progress. Red marks what is refused, blocked or unchecked. Green marks what is approved or shipped.
4. Names that other lines point at, such as objects, behaviours, modules and values, are purple and bold.
5. Underlined text is a reference you can follow: a pull request, a commit or a release.

## Palette

| Role | Marks | Dark theme | Light theme |
|---|---|---|---|
| Structure keyword | `object`, `behaviour`, `is`, `uses` | `#6CB6FF` bold | `#0550AE` bold |
| Name | object, behaviour, module and value names | `#DCBDFB` bold | `#8250DF` bold |
| Behaviour keyword | `when`, `and`, `or`, `then`, `because` | `#F69D50` bold | `#BC4C00` bold |
| Knowledge keyword | `rule`, `value`, `setting`, `decision`, `answer:`, `task` | `#57AB5A` bold | `#116329` bold |
| Role | `owner:`, `client:`, `vendor:`, the agent such as `claude:` or `codex:`, `over:`, `from` | `#FC8DC7` | `#BF3989` |
| Open or unconfirmed | `open`, `chosen by <agent>`, `prompted` to `pushed` | `#DAAA3F` bold | `#9A6700` bold |
| Refused or blocked | `refused`, `waiting`, `proof none`, an unknown keyword | `#F47067` bold | `#CF222E` bold |
| Approved or shipped | `approved`, `merged`, `deployed`, `released` | `#8DDB8C` bold | `#1A7F37` bold |
| Machine line | `code`, `proof`, `state`, `origin` and their paths | `#768390` | `#6E7781` |
| Date and number | dates, numbers with their unit, `production` | `#96D0FF` | `#0A3069` |
| Reference | `cms#93`, `cms@cc681c1f`, `npm @acme/sdk 0.1.8` | `#96D0FF` underlined | `#0969DA` underlined |
| Note | `note` lines | `#636E7B` italic | `#8C959F` italic |

`editors/palette.json` holds these values and is their only source. `node editors/build.mjs` rebuilds the VS Code defaults and the two themes from it.

## Files

| File | Use |
|---|---|
| `editors/i.tmLanguage.json` | the TextMate grammar; VS Code, Shiki, Sublime Text and most highlighters read this format |
| `editors/palette.json` | the colours of each role |
| `editors/themes/i-dark.json`, `editors/themes/i-light.json` | TextMate themes for renderers such as Shiki |
| `editors/vscode/` | the VS Code extension: the grammar, and the palette as default colours for every dark and light theme |
| `editors/sample.i` | a file that uses every keyword and form, for checking the grammar |
| `editors/render.mjs` | renders the snippets of `docs/snippets/` to SVG for GitHub |
| `docs/snippets/`, `docs/images/` | the examples shown in the docs, and their coloured renders |

## Installing in VS Code

Link the extension folder into VS Code's extensions folder, then reload the window:

```
ln -s "$(pwd)/editors/vscode" ~/.vscode/extensions/i-language
```

Remove the link to uninstall. The extension colours `.i` files in any theme; a theme name that contains "Dark" or "Light" gets the matching palette.

## On GitHub

GitHub's language detector, Linguist, assigns `.i` to SWIG and to two assembly languages, and Linguist adds a new language only once thousands of its files exist on public GitHub. Until then, two measures apply.

1. `.gitattributes` marks `.i` files as plain text, so GitHub stops colouring them as C++ and leaves them out of the repository's language statistics.
2. Code examples in Markdown are SVG images coloured with the palette, one for dark mode and one for light mode, followed by the plain text for copying.

An example lives in `docs/snippets/<name>.i`. A Markdown file places it with two marker lines:

```
<!-- i:lock-screen -->
<!-- /i -->
```

`cd editors && npm install && npm run render` writes `docs/images/<name>-dark.svg` and `docs/images/<name>-light.svg`, and fills every marker pair in `README.md`, `docs/guide.md` and `docs/colours.md`. Edit the snippet file, never the text between the markers.
