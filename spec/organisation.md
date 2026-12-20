# Organisation

The file organisation of i follows Lost and Lucky, the Interpretable Context Methodology (ICM) of Jake Van Clief: https://github.com/RinDig/Interpretable-Context-Methodology. ICM gives an agent five layers of context. The agent reads down the layers and stops once it has what it needs.

## Layers

| Layer | i file | The agent learns |
|---|---|---|
| 0 | `CLAUDE.md` at the project root | that the project uses i, and where the `i/` folder is |
| 1 | `i/CONTEXT.md` | which repository each product name stands for, and which `.i` file holds which object, covering which code folders |
| 2 | `i/compiler/0N-stage/CONTEXT.md` | what one compiler stage reads, does and writes |
| 3 | `i/objects/**/*.i` and `i/_spec/` | the objects of the product, and the rules of i |
| 4 | `i/compiler/0N-stage/output/` | the diff, the plan and the record of the current run |

## Tree

```
project/
  CLAUDE.md
  i/
    CONTEXT.md
    CHEATSHEET.md
    CHEATSHEET.html
    open.i
    _spec/
      language.md
      states.md
      organisation.md
    objects/
      accounts/
        cloudinary-account.i
      app/
        agent-thread.i
        lock-screen.i
    compiler/
      01-diff/
        CONTEXT.md
        output/
      02-implement/
        CONTEXT.md
        output/
      03-record/
        CONTEXT.md
        output/
```

## Placement rules

1. A `.i` file holds one object, and the file carries the object's name: `lock-screen.i` holds `object lock-screen`.
2. Under `objects/`, a folder groups the objects of one part of the product, named in its users' words. The folders follow the product and can differ from the code folders.
3. Names of files and folders use lowercase words joined by hyphens, with no spaces.
4. A `.i` file stays under 200 lines. A longer object splits into smaller objects, and the first one `uses` the others.
5. An object lives in one file only. Other objects name it on a `uses` line.
6. Third party accounts live in `objects/accounts/`.
7. `i/CONTEXT.md` routes and holds no behaviour. Its table lists every object with its file, its repository and its code folders, and the file stays under 80 lines. A larger product gives each folder of `objects/` its own `CONTEXT.md`.
8. `_spec/` holds a copy of the `spec/` folder of the i repository.
9. The compiler's `output/` folders hold only `.gitkeep` in git.
10. A product spread over several repositories keeps one `i/` folder, in the repository its owner chooses, and every `code` line names the product of its repository.
11. A module is the `i/` folder of one product, and its name is the product's name. An object of one module reaches an object of another module with `uses <module>/<object>`.
12. `i/CONTEXT.md` maps each product name that i lines use to its repository, and lists the other modules the module reaches. i lines use the product name only, so a repository owner or a repository name that holds a private name appears in this table alone.
13. `i/open.i` lists the open questions of the module, each with a `note` that names its file and line. A person answers there or in the object's file, with an `answer:` line under the question. The compiler rewrites the list after every record and on `i open`, keeps the answers written in it, and moves them under their questions at compile. It holds no object, and `i check` leaves it out.

A routing file looks like this:

```
## Products
| Product | Repository |
|---|---|
| wallet | acme/wallet |
| sdk | acme/sdk |

## Modules reached
| Module | Repository |
|---|---|
| cms | acme/cms |

## Objects
| Object | File | Product | Code |
|---|---|---|---|
| lock-screen | objects/app/lock-screen.i | wallet | src/ui/, src/background/ |
| cloudinary-account | objects/accounts/cloudinary-account.i | none | none |
```

## Compiler stages

Each stage is a folder whose `CONTEXT.md` lists its inputs, its process and its outputs. A human can open and edit every output before the next stage runs. `spec/compiler.md` defines how the compiler runs the stages.

| Stage | Reads | Writes |
|---|---|---|
| `01-diff` | the git diff of `objects/` | `output/diff.md`: the behaviours, rules, values and settings the user added, changed or deleted |
| `02-implement` | `diff.md`, the blocks it names, their `code` files, and the objects on their `uses` lines | the code change on a branch, and `output/plan.md` |
| `03-record` | the code change, its tests and the session log | the `code`, `proof`, `state` and `origin` lines, and `i/CONTEXT.md` |

The two ways to handle i enter at different stages. A user who edits a `.i` file starts at `01-diff`. Post programming starts at `03-record`, with the commits and the log of the session that coded the feature.

`03-record` reads the raw session log, since a summary can drop prompts sent while the agent was working. It also runs the drift check of `spec/states.md`.

## Example modules

A module written to show i, outside a real project, can leave out layer 0, `_spec/` and `compiler/`.
