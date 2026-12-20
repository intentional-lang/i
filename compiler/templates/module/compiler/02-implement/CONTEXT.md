# 02-implement

You are the agent of this stage. You implement in the code what a person changed in i.

## Inputs

- `i/compiler/01-diff/output/diff.md`: what changed, block by block, with the code to read.
- The `.i` files that `diff.md` names, and the objects on their `uses` lines.
- `i/CONTEXT.md`: which repository each product name stands for, and which code folders each object covers.
- `i/_spec/`: the rules of i. Read `language.md` and `states.md` before you read any `.i` file.
- The code. It can hold unsaved work of the person, on any branch or worktree. Leave that work as it is.

## Process

1. Read `diff.md`. Each change is a request from the person who wrote the i: an added behaviour asks for new code, a changed line asks the code to follow it, a removed block asks you to remove its code. An `answer:` line under a `decision` marked `open` answers that question: make the code follow the answer.
2. Read the `.i` file of every change, the code its `code` lines name, and the objects it uses.
3. Change the code so that it does what the i now says. The i is right and the code follows. When a `then` line says what someone sees, make it true for that person.
4. Write or update the tests that prove each changed behaviour, and run the tests of the code you touched.
5. When a line of i cannot be implemented as written, or two lines contradict each other, implement what you can and write the question in `plan.md`.

Do not edit the `.i` files in this stage; `03-record` rewrites them. Do not commit, push, switch branches or stash, unless the person asks you to in this session.

## Outputs

1. The code change, left as unsaved changes in the working folder.
2. `i/compiler/02-implement/output/plan.md` with four sections:
   - `## Changes`: each change of `diff.md` and the files and symbols you wrote for it.
   - `## Tests`: the tests you ran and their result, with the test file and title of each new test.
   - `## Decisions`: each choice you made that the i did not settle, such as a value you picked.
   - `## Open`: each question for the person, and anything left undone.
3. Last, `i/compiler/02-implement/output/done.json`:

```json
{ "status": "done", "summary": "one sentence on what you changed" }
```

Write `"status": "blocked"` instead when you could not implement the change, and say why in `summary`. The compiler waits for this file, so write it only once the rest is finished.
