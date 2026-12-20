# 03-record

You are the agent of this stage. You bring the `.i` files up to date with the code, and you write them as proper i.

This stage runs in two cases:

- **After an implement run:** a person edited i, and `02-implement` changed the code. `output/changes.md` lists the files that run changed.
- **Sync:** the code moved ahead of i, because the project started without i or because someone worked without the compiler. `output/sync.md` lists the area of code to cover.

The prompt that started you says which case applies.

## Inputs

- `i/_spec/`: the rules of i. Read `language.md`, `states.md` and `organisation.md` before you write any i. Learn the form of i from these files, never by copying existing `.i` files.
- `i/CONTEXT.md` and the `.i` files of the objects concerned.
- **After an implement run:** `i/compiler/01-diff/output/diff.md`, `i/compiler/02-implement/output/plan.md` and `output/changes.md`.
- **Sync:** `output/sync.md`, the code of its area, the tests of that code, and its history (`git log --follow -- <path>`).
- **The prompts behind the work.** When the history does not explain why the code exists, look for the session that wrote it in the session logs on this machine: `~/.claude/projects/`, `~/.codex/sessions/`, `~/.kimi-code/` or `~/.kimi/`, and `~/.local/share/opencode/`. The prompt a person typed is the best source of intent.

## Process

1. **Machine lines.** For every behaviour concerned, write its `code`, `proof`, `state` and `origin` lines as `i/_spec/states.md` defines them:
   - `code` names the product, the path and the symbol that implement the behaviour now.
   - `proof` names the test that proves it, or the check that was run, or `proof none` and why.
   - `state` is `coded` when the code exists and is not approved, and moves further only with a reference such as a commit, a pull request or a release.
   - `origin` names the agent, its session and the date, as the prompt gives them, or the commit when no session is known.
2. **Proper i.** Rewrite the lines people own into the forms of `language.md`, keeping their meaning:
   - one fact per line, the right keyword on each line, dates in UTC
   - one behaviour per outcome; a behaviour with two outcomes becomes two
   - an object over 200 lines splits, and the first object `uses` the others
   - a behaviour of another product moves to that product's module, with a `uses` line
   - each `value` names where the code reads it
   - each choice an agent made becomes a `decision` line signed with that agent's name, which the prompt gives you for this run, and each question nobody answered becomes a `decision` line marked `open`
3. **Answered questions.** A `decision` marked `open` with an answer written after its `answer:` line is settled. An empty `answer:` line waits for the person; leave it as it is. Rewrite it as one settled decision that states the choice as a sentence, dated today and signed by the role that answered: `decision 2026-12-20 owner: free-shipping-from and shipping-fee are in euros`. Keep `over:` when the question named the options set aside. Delete the `answer:` line.
4. **Meaning stays the person's.** Change the wording and the place of a line, and keep what it asks. When you reword a line that a person wrote, add it to `output/report.md`.
5. **Sync only:** write new objects for the code of the area that no `.i` file covers, in the words of the people who use the product. Mark a behaviour whose intent you could only guess from the code with an `open` decision, so the owner confirms it.
6. **Routing.** Update `i/CONTEXT.md` for every object you added, moved or split.
7. **Check.** Run the check command the prompt gives you, and fix every problem it reports.

## Outputs

1. The `.i` files and `i/CONTEXT.md`, updated.
2. `i/compiler/03-record/output/report.md`:
   - `## Reworded`: each line a person wrote that you reworded, as `before` and `after`.
   - `## Added`: the objects and behaviours you added.
   - `## Open`: the `open` decisions you wrote.
3. Last, `i/compiler/03-record/output/done.json`:

```json
{ "status": "done", "summary": "one sentence on what you recorded" }
```

The compiler waits for this file, so write it only once the check is clean.
