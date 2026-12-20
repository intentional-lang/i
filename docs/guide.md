# A guide to i

This guide explains i to someone who has never read it. The `spec/` folder holds the exact rules; this guide shows how to use them.

## Reading a block

An i file describes one object. Here is a whole one.

<!-- i:photo-upload -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/photo-upload-dark.svg">
  <img alt="The i object photo-upload, coloured" src="images/photo-upload-light.svg">
</picture>

<details><summary>Plain text</summary>

```
object photo-upload
  is the button and the page where a member adds photos to an album
  uses image-store
  rule a photo never leaves the album its member chose
  value max-size 20 MB in src/upload/limits.ts
  code albums:src/upload/UploadPage.tsx UploadPage
  code albums:src/upload/resize.ts resizePhoto

  behaviour photo-appears-at-once
    when a member drops a photo on the album
    then the photo shows in the album before the upload ends
    and a bar shows how much of the upload is left
    because members leave the page when nothing moves
    proof test src/upload/upload.test.ts "shows the photo before the upload ends"
    state merged albums#41 2026-12-10
    origin session claude 7b2e91c0 2026-12-09

  behaviour too-large-photo
    when a member drops a photo larger than max-size
    then the album shows the photo's size and the limit
    and nothing is uploaded
    decision 2026-12-09 owner: show the limit, over: shrink the photo in silence
    proof check 2026-12-10 dropped a 31 MB photo on the album page
    state merged albums#41 2026-12-10
```

</details>
<!-- /i -->

Read the block from the top.

- `object` and `is` name the thing and say what it is, in the words its users say.
- `uses` points to another object, `image-store`, which has its own file.
- `rule` holds something true at all times. `value` holds a number the code reads, and says where.
- Each `behaviour` is one thing the object does: a situation (`when`), what someone sees (`then`) and why (`because`).
- `decision` records a choice, who made it and what it set aside.
- `code`, `proof`, `state` and `origin` belong to the LLM. They say where the code is, how it was checked, how far it has gone and which session asked for it.

## Writing a behaviour

Write what someone sees, in the present tense, as it reads once the code ships.

```
    then the photo shows in the album before the upload ends
```

Leave out how the code does it. "The upload uses a presigned URL" belongs in the code and the pull request. When the one who sees is not the user, name them: `then a crawler finds`, `then the operator sees`.

One situation leads to one result. A photo that is too large leads to another result, so it gets its own behaviour.

The keywords are English. The text after them can be in any language, and the LLM reads it in any language. Loose sentences are fine; one fact per line is the only demand.

## Changing the product through i

Open the `.i` file, change a line, save, and run `i compile`, or click Compile in VS Code.

```
-   value max-size 20 MB in src/upload/limits.ts
+   value max-size 50 MB in src/upload/limits.ts
```

The compiler runs in three stages:

1. It compares the `.i` files with the last compile and writes the changed blocks to `diff.md`. No model runs in this stage.
2. An agent reads the changed blocks, the code on their `code` lines and the objects on their `uses` lines, then changes the code and runs the tests.
3. An agent writes the `code`, `proof`, `state` and `origin` lines, and rewrites your lines into proper i without changing what they ask. `report.md` lists every line it reworded.

The agent works in a terminal you see, so you can watch it and type into it. You pick the harness, such as Claude Code, Codex, Kimi Code or OpenCode, and you pick the model. A model the harness does not reach by itself runs through magpie, a router on your computer. The code you had not saved, committed or pushed stays as it was. The agent's changes stay unsaved for you to review, and `i undo` puts the code back.

To remove a behaviour, delete its lines. The agent removes the code that implemented it.

## After a prompt

When you ask an LLM for a feature in a chat, the LLM codes it and then writes it into i: it finds the right object through `i/CONTEXT.md`, adds or updates the behaviour, and fills in `code`, `proof`, `state` and `origin`. Your prompt and the decisions you took in the chat end up in lines you can read later.

When the agent commits without touching i, nobody has to act. `i init` installs a git hook that starts a recorder in the background after such a commit. The recorder has an agent write the `.i` files from the commit and the session, then commits them on top. You and your agent keep working meanwhile. `i status` lists what is still missing, and `i sync` covers code written before the project had i.

## What goes in i and what stays out

| Goes in i | Stays out of i |
|---|---|
| features, screens, services, documentation that ships with the product | articles, briefs, roadmaps |
| third party accounts the product needs, with their `setting` lines | routine cleanups, backups and deploys |
| a one off action that left a lasting effect, as a `task` line | the story of a bug, which lives in its pull request |
| answers found by research, as `decision` lines | earlier forms of a behaviour, which live in git |

## How far a behaviour has gone

A behaviour moves from `prompted` to `coded`, `accepted`, `pushed` and `merged`, then to `deployed` when it runs on a server or `released` when it ships as a package or an app. `waiting` says who has to act. `spec/states.md` lists the forms.

## Where the files are

Every project that uses i has an `i/` folder. `i/CONTEXT.md` lists every object and its file. The `.i` files sit in `i/objects/`, grouped by part of the product, one object per file. `spec/organisation.md` gives the whole tree and the compiler stages.
