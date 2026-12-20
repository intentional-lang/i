# i for VS Code

i, short for intentional, is a very very high level programming language. A `.i` file says what a product does and why, in lines that people and LLMs both read. You change a line, click Compile, and an agent changes the code to match.

![A .i file in VS Code, with an open question and its answer](images/shipping-cost.png)

## What the extension does

- **Colours** every line of a `.i` file by its role: what people write, what the agent writes, decisions, open questions and their answers.
- **Compile** (the ▶ button) sends the `.i` lines you changed to an agent, which changes the code and rewrites the `.i` files into proper i. The agent runs in a terminal tab, so you watch it work and can type to it.
- **Sync** writes i for code that has none yet. The status bar shows how many files are not in i, and the Explorer menu syncs one folder.
- **Open questions** each wait under an empty `answer:` line. `i/open.i` lists them all, with a link to each one. Write the answer after the colon, then compile.
- **Indentation and word wrap** follow the structure of i as you type.
- **The cheat sheet** opens from the i menu, as one page or as text.

## Agents and models

Compile works with Claude Code, Codex, Kimi Code, OpenCode, Gemini CLI and Hermes. Pick one in the status bar. A model the harness does not run by itself goes through [magpie](https://github.com/yetone/magpie), so GPT can run in Kimi Code or Claude in Codex. The compiler ships inside the extension and needs nothing else installed besides the harness.

## Start

1. Open a project and run **i: Init** from the command palette. It adds an `i/` folder with the cheat sheet, then offers to sync.
2. Accept the sync, so an agent describes the code that exists.
3. Edit a `.i` file, save, and click ▶.

## Settings

| Setting | What it does |
|---|---|
| `i.harness` | the harness that runs the agent, `claude` by default |
| `i.model` | the model; `magpie/<provider>/<model>` runs any model through magpie |
| `i.base` | what the `.i` files are compared with: the last compile, `HEAD`, a branch, a commit, or the code |
| `i.hidden` | runs the agent in the i output panel instead of a terminal tab |

The language, its rules and the compiler live at [github.com/intentional-lang/i](https://github.com/intentional-lang/i).
