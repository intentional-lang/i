# 01-diff

The compiler runs this stage itself. No agent reads this file to act on it.

## Inputs

- The `.i` files under `i/objects/` as they are now, saved or not.
- The base they are compared with: the last compile (the default), a git commit or branch, or the code itself.

## Process

1. The compiler parses both versions of every changed `.i` file into blocks: the object, its behaviours, rules, values, settings, decisions and tasks.
2. A block whose lines owned by people changed becomes a change to implement.
3. A block where only `code`, `proof`, `state` or `origin` lines changed is listed as drift.
4. For each change, the compiler lists the `code` lines to read and the objects on its `uses` lines.

## Outputs

- `output/diff.md`: the changes block by block, with the lines before and after, the code to read and the objects used.
