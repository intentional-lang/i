# i

i, short for intentional, is a very very high level programming language. A `.i` file says what a product does and why, in lines that people and LLMs both read. You change a line, run `i compile`, and an agent changes the code to match.

```sh
npm install -g intentional-lang
i init              # in your project: makes i/ and installs the hooks
i sync --all        # an agent describes the code that exists
i compile           # after you edit .i files
```

`i compile` runs Claude Code, Codex, Kimi Code, OpenCode, Gemini CLI or Hermes, with any model through magpie. `i help` lists every command.

In VS Code, the extension `intentional-lang.i-language` adds colours and a Compile button, and ships this command inside it.

The language, its rules and the compiler live at [github.com/intentional-lang/i](https://github.com/intentional-lang/i).
