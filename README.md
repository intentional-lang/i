# i

i, short for intentional, is a very very high level programming language (VVHLPL). It describes what a product does and why, in lines that people and LLMs both read.

<!-- i:lock-screen -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/lock-screen-dark.svg">
  <img alt="The i object lock-screen, coloured" src="docs/images/lock-screen-light.svg">
</picture>

<details><summary>Plain text</summary>

```
object lock-screen
  is the screen of the locked wallet app
  code wallet:src/ui/Unlock.tsx useDeviceUnlock

  behaviour asks-without-a-tap
    when the lock screen shows
    and unlock with a face or a finger is on
    then the phone asks for the face or the finger with no tap
    because the user expects the app to ask by itself
    decision 2026-12-16 owner: refused a button to start the unlock
    proof test e2e/unlock.e2e.ts "asks the phone once with no tap"
    state merged wallet#33 2026-12-16
```

</details>
<!-- /i -->

## Why i exists

An LLM writes most of the code now. The prompt that asked for a feature gets lost in the depth of old sessions, and nobody reads the code the LLM wrote. An i file keeps the intention, the behaviour and the decisions in a form a person can read and change.

## Two ways to use it

1. **Post programming.** A prompt asks for a feature and an LLM codes it. The LLM then writes the feature into the right `.i` file.
2. **Editing i.** A user changes a line of a `.i` file and runs `i compile`. The compiler sends the diff to an agent, which reads the diff, the code and the related files, then changes the code and rewrites the `.i` files into proper i.

## Compile

```sh
npm install -g intentional-lang
i init              # in your project: makes i/ and installs the hooks
i sync --all        # an agent describes the code that exists
i compile           # after you edit .i files
```

The compiler runs any harness with any model: `i compile --harness kimi --model codex/gpt-6.2-sol` runs GPT on a ChatGPT subscription inside Kimi Code, through magpie. `i models` lists the models magpie reaches. `spec/compiler.md` explains how.

## Read next

- `docs/guide.md` explains i with examples, for people.
- `docs/cheatsheet.html` puts everything needed to write i on one page, to read on screen or print on A4. `docs/cheatsheet.md` holds the same as text. `i init` copies both into each project, as `i/CHEATSHEET.html` and `i/CHEATSHEET.md`. `node docs/visual/build.mjs` rebuilds the page and its PDF from `docs/visual/`.
- `spec/language.md` defines the 20 keywords and their rules.
- `spec/states.md` defines states, references and proofs.
- `spec/organisation.md` defines where `.i` files live, following Lost and Lucky (ICM).
- `spec/compiler.md` defines the compiler and its commands.
- `docs/colours.md` explains the colour system, and `editors/` holds the grammar and the VS Code extension.
- `ROADMAP.md` lists what comes next.
