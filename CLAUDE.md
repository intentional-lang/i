# i

i is a VVHLPL, a very very high level programming language. This repository holds the language.

## What i is

i is an object, intention and behaviour oriented programming language. Human commoners can read i code, and so can LLMs.

i is the bridge between the prompt and the code. The prompt that asked for a feature gets lost in the depth of sessions. The code that the LLM wrote is never read anymore. The i file stays readable and keeps what both of them said.

## Files

i files use the `.i` extension. They are organised per the lostandlucky file organisation, the Interpretable Context Methodology (ICM) of Jake Van Clief. When you create or look for an i file, place it or find it according to that organisation.

The `spec/` folder defines i: `spec/language.md` holds the keywords and rules, `spec/states.md` the states, references and proofs, `spec/organisation.md` the place of every `.i` file in a project, and `spec/compiler.md` how the compiler runs. Read the first three before you write or edit any i code, and the fourth before you change the compiler. `docs/guide.md` explains i to people.

## How to handle i

There are two ways to handle i. Each one tells you what to do.

### 1. Post programming

A prompt introduces a new feature, and you, the LLM, code it. Once the code is done, add the feature to the appropriate i file, written per the i language specification. Every new feature goes into i this way, so the i files keep up with the code.

### 2. A user edits i

A user modifies an i code block and pushes it to the "compiler". The compiler automatically detects the diffs and posts them to you. When you receive a diff:

1. Read the diff.
2. Read the code that the changed i block describes.
3. Read the related files, both in the code and in i.
4. Implement the change that the user wants in the code.
