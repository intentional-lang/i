# i cheat sheet

i files say what a product does, in words its users would use. You edit a `.i` file, you compile, and an agent changes the code to match. This page holds everything you need to write i in any project that ran `i init`. The full rules are in `i/_spec/`.

## The loop

1. Open the `.i` file of the object you want to change, under `i/objects/`. `i/CONTEXT.md` lists every object and its file.
2. Write what you want, in plain sentences.
3. Save, then click ▶ at the top right of the editor, or run `i compile`.
4. An agent changes the code, runs the tests, and rewrites your lines into proper i.
5. Read the changes. They stay uncommitted until you commit them. `i undo` puts the code back as it was before the agent ran.

When you work in an agent without the compiler, commit as usual. A recorder writes the matching i in the background after each commit.

## An object

```i
object cart
  is the basket a customer fills before paying
  uses catalogue
  value MAX_ITEMS 10 items in shop:src/cart.js
  rule a cart never holds an item that is out of stock

  behaviour refuses-a-full-cart
    when the customer adds an item to a cart that holds MAX_ITEMS items
    then the customer sees that the cart is full
    because a full cart slows the checkout
    code shop:src/cart.js addItem
    proof test test/cart.test.js "refuses an item past the limit"
    state merged shop#12 2026-12-20
    origin session claude f486e8d4 2026-12-20
```

Two spaces of indentation put a line inside the block above it. Blank lines separate blocks.

## What you write, and what the agent writes

| You write | The agent writes |
|---|---|
| `object`, `is`, `uses`, `behaviour` | `code`: the file and symbol that do it |
| `when`, `and`, `or`, `then`, `because` | `proof`: the test or check that shows it works |
| `rule`, `value`, `setting`, `decision`, `answer:`, `task`, `note` | `state`: how far it has gone |
| | `origin`: the session that built it |

Leave the four agent lines out of what you write. The compiler ignores any you type, and an editor's suggestions often invent them. A new behaviour needs only its name, a `when` line and a `then` line:

```i
  behaviour allows-removing-items
    when the customer removes an item from the cart
    then the item is no longer in the cart
```

## The 20 keywords

| Keyword | The line holds | Example |
|---|---|---|
| `object` | the name of the thing | `object cart` |
| `is` | one sentence on what it is | `is the basket a customer fills before paying` |
| `uses` | another object it depends on | `uses catalogue`, or `uses cms/tenant` for another module |
| `behaviour` | a short name for one thing it does | `behaviour refuses-a-full-cart` |
| `when` | the situation that starts it | `when the customer adds an item` |
| `and` | one more condition, or one more result | `and the cart holds MAX_ITEMS items` |
| `or` | another situation with the same result | `or the customer pastes a list of items` |
| `then` | what someone sees happen | `then the customer sees that the cart is full` |
| `because` | the intention behind it | `because a full cart slows the checkout` |
| `rule` | something true at all times | `rule a cart never holds an item that is out of stock` |
| `value` | a number the code reads, and where | `value MAX_ITEMS 10 items in shop:src/cart.js` |
| `setting` | a setting held on a third party account | `setting monthly spending cap 1 dollar` |
| `decision` | a choice, its date and who made it | `decision 2026-12-20 owner: carts expire after 30 days` |
| `answer:` | the answer to an open decision, under it | `answer: euros` |
| `task` | a one off action with a lasting effect | `task 2026-12-20 emptied the carts left over from the test` |
| `note` | a comment for people | `note the payment provider changes its limits often` |
| `code` | agent: file and symbol | `code shop:src/cart.js addItem` |
| `proof` | agent: how it was checked | `proof test test/cart.test.js "adds the prices"` |
| `state` | agent: how far it has gone | `state deployed production 2026-12-20` |
| `origin` | agent: the session behind it | `origin session codex 01a2942b 2026-12-20` |

## Writing a behaviour

- One situation leads to one result. When a situation has two outcomes, write two behaviours.
- A `then` line says what someone sees. The code says how it happens.
- A `then` line names its observer when the observer is not the user: `then the operator sees the cost of the run`.
- Write in the present tense, as the line will read once the code ships.
- Name a `value` in a `when` or `then` line instead of repeating its number: `when the cart holds MAX_ITEMS items`.
- To remove a behaviour, delete its lines and compile. The agent removes its code.
- To fix a bug, correct the `then` line so it says what should happen, and compile.

## Decisions

```i
  decision 2026-12-20 owner: bill by the month, over: bill by the year
  decision 2026-12-20 owner: refused a button that empties the cart
  decision 2026-12-20 owner: open, should a cart survive a logout
  decision 2026-12-20 claude: remove an item by its position, over: by its product id
```

A decision names a role, never a person: `owner`, `client`, `vendor`, or the agent that chose, such as `claude` or `codex`. `over:` names the option set aside. `refused` records a no. `open` marks a question waiting for its answer, signed by the person who will answer it. An agent's decision is a choice you can change: edit the line and compile.

To answer an open question, write an `answer:` line under it, in the object's file or in `i/open.i`, which lists every open question with its file and line:

```i
  decision 2026-12-20 owner: open, which currency the shipping fees are in
    answer: euros
```

The next compile makes the code follow the answer, turns the question into a settled decision, and takes it off `i/open.i`.

## States

| State | The behaviour |
|---|---|
| `prompted` | is written in i, and no code does it yet |
| `coded` | has code nobody has approved |
| `accepted` | has code the owner approved |
| `pushed` | has code on a remote branch |
| `merged` | has code on the main branch |
| `deployed` | runs in production |
| `released` | is published as a package or an app |
| `waiting` | is blocked, and the line says by whom |

References after the state say where it is: `shop#12` for a pull request, `shop@cf0be8b` for a commit, `npm @acme/sdk 0.1.8` for a release, `production` for a deploy.

## Files and folders

- A `.i` file holds one object and carries its name: `cart.i` holds `object cart`.
- Names are lowercase words joined by hyphens.
- A file stays under 200 lines. A longer object splits into smaller ones, and the first one `uses` the others.
- Folders under `i/objects/` follow the product in its users' words. Third party accounts go in `i/objects/accounts/`.
- `i/CONTEXT.md` maps each product name to its repository and lists every object. `code` lines use the product name: `code shop:src/cart.js`.

## Rules the check enforces

- Keywords are English and lowercase. The text after them can be in any language.
- Indentation goes by two spaces.
- Dates are written `2026-12-20`, in UTC.
- No em or en dash appears in a line. Use a comma, a colon or a new line.
- No line carries the private name of a third party.
- Every behaviour has at least one `proof` line and one `state` line. A behaviour you just wrote has neither until you compile, so `i check` reports it until then.

Articles, briefs, roadmaps and notes on how the agent works stay out of i.

## Commands

| Command | Does |
|---|---|
| `i compile` | the agent implements your edits, then rewrites the i |
| `i undo` | puts the code back as it was before the last agent run |
| `i status` | lists code with no object, work not yet recorded, and drift |
| `i sync` | writes i for code that has none, or for work done without the compiler |
| `i check` | checks the `.i` files against the rules |
| `i open` | lists the questions that wait for an answer, and refreshes `i/open.i` |
| `i harnesses` | lists the agents installed and the models they reach |

`--harness` and `--model` pick the agent and the model for one run: `i compile --harness codex --model magpie/claude/claude-sonnet-5-5`. The defaults live in `i/compiler/compiler.json`.

## In VS Code

- ▶ at the top right of a `.i` file compiles. The `i` item in the status bar opens the menu: harness, model, status, sync, open questions, undo.
- Each open question has an empty `answer:` line under it. Write your answer after the colon.
- Typing a keyword followed by a space moves its line to the right depth. Long lines wrap at the editor's width.
- Grey italic text while you type is an editor suggestion. Tab accepts it and Esc drops it. Delete any `code`, `proof`, `state` or `origin` line it adds.
