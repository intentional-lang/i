# Changelog

## 0.1.0, 2026-12-20

The first public version.

- The language: 20 keywords, states, references and proofs, and the place of every `.i` file in a project, in `spec/`.
- The compiler `i`: `init`, `check`, `compile` (diff, implement, record), `undo`, `status`, `sync`, `open`, `hooks` and `models`. It runs Claude Code, Codex, Kimi Code, OpenCode, Gemini CLI and Hermes, with any model through magpie.
- Open questions: each waits under an `answer:` line, `i/open.i` lists them all, and the next compile applies the answers.
- The VS Code extension: colours, word wrap, indentation, compile and sync from the editor, and links from `i/open.i` to each question.
- A cheat sheet, as text and as one printable page.
