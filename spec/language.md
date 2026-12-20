# The i language

This file defines the lines of an i file, its 20 keywords and the rules that govern them. `spec/states.md` defines states, references and proofs. `spec/organisation.md` defines where `.i` files live and how the compiler reads them.

## Lines

An i file is a list of lines. Each line starts with a keyword, and free text follows the keyword.

1. Keywords are English and lowercase.
2. The text after a keyword can be in any language. The LLM reads its meaning, so a line in French, in Hebrew or in loose English is valid.
3. A line holds one fact.
4. Two spaces of indentation put a line inside the block above it.
5. Blank lines separate blocks and carry no meaning.
6. Dates use the form `2026-12-19` and are in UTC.

## Keywords

| Group | Keyword | The line holds | Written by |
|---|---|---|---|
| Structure | `object` | the name of the thing, in the words of its users | user or LLM |
| | `is` | one sentence that says what the object is | user or LLM |
| | `uses` | the name of another object this object depends on | user or LLM |
| | `behaviour` | a short name for one thing the object does | user or LLM |
| Behaviour | `when` | the situation that starts the behaviour | user or LLM |
| | `and` | one more condition after `when`, or one more result after `then` | user or LLM |
| | `or` | another situation that starts the same behaviour | user or LLM |
| | `then` | what someone sees happen | user or LLM |
| | `because` | the intention behind the behaviour | user or LLM |
| Knowledge | `rule` | something true of the object at all times | user or LLM |
| | `value` | a number or a setting the code reads, and where it lives | user or LLM |
| | `setting` | a setting held on a third party account | user or LLM |
| | `decision` | a choice, its date and the role of the person who made it | user or LLM |
| | `answer:` | the answer to a `decision` marked `open`, one level under it | user |
| | `task` | a one off action that left a lasting effect | user or LLM |
| | `note` | a comment for people; the compiler ignores it | user or LLM |
| Machine | `code` | the product, file and symbol that implement the object | LLM |
| | `proof` | how the behaviour was checked | LLM |
| | `state` | how far the behaviour has gone, and where | LLM |
| | `origin` | the session that prompted the behaviour | LLM |

The user owns the lines of the first 16 keywords. The LLM owns `code`, `proof`, `state` and `origin`, and keeps them true. The compiler sends a diff to the LLM only when a line the user owns changes.

## Line forms

### Structure

```
object image-cdn
  is the service that serves every image of the sites
  uses cloudinary-account
```

An object name uses lowercase words joined by hyphens. An object can be a feature, a screen, a service, a third party account, a document that ships with the product, or a single record such as one sale.

An object can have no behaviour when it holds rules, values, settings, decisions or tasks. A third party account gets an object when a behaviour depends on a setting, a rule or a decision held there. An account on a server the owner runs, such as a Unix user, belongs to the object of that server.

A `uses` line names an object of the same module by its name, and an object of another module as `<module>/<object>`: `uses cms/tenant-margin`.

### Behaviour

```
  behaviour asks-without-a-tap
    when the lock screen shows
    or the app comes back on screen while the wallet is locked
    and unlock with a face or a finger is on
    then the phone asks for the face or the finger with no tap
    and the phone shows one prompt at a time
    because the user expects the app to ask by itself
```

A `then` line names its observer when the observer is not the user: `then a crawler finds the article in the news sitemap`, `then the operator sees the cost of the run`. A `then` line can describe what the eye sees, and can end with the path of a picture of the expected result. When the users of an object are developers, `then` lines can name functions, routes and fields.

A `when` line can hold a calendar date: `when the date is between 2026-12-16 and 2026-12-30`.

A `when` or `then` line can name a `value` of its object instead of repeating the number: `when a member drops a photo larger than max-size`. A `then` line holds no count that changes over time, such as the number of models in a catalogue; a `value` line names where that count is read.

One situation leads to one result. A situation with two outcomes becomes two behaviours, one per outcome.

A behaviour can have several `because` lines. A `because` line can point at a feature that exists in i only as `prompted`.

### Knowledge

```
  rule no text leaves the site with a private name in it
  value max-upload 20 MB in albums:src/upload/limits.ts
  value retry-after 60 seconds in env RETRY_AFTER, chosen by codex
  value commission 12 percent in database tenants
  setting monthly spending cap 1 dollar
  decision 2026-11-25 owner: bill GLM 5.4 at the GLM 5.3 rate, over: show no cost
  decision 2026-12-16 owner: refused a button to start the unlock
  decision 2026-12-16 vendor: Cloudinary limits the free plan to 25 credits
  decision 2026-12-17 owner: open, should test leads from the preview site reach advisers
  decision 2026-12-18 owner: approved the whole security review of 2026-12-18
  task 2026-11-26 moved 3,000 images to the new store; old links redirect images@4f2a9c1
  note the provider changes its free tier often; check before relying on it
```

A `value` line names where the code reads the value: a file as `product:path`, an environment variable as `env NAME`, or a database table or collection as `database <name>`. The product can be left out when the module covers a single repository. For code outside git, the path is relative to the place the object's `note` names. A value the owner never confirmed ends with `chosen by` and the agent that chose it, such as `chosen by claude`. A user who edits a `value` line changes the code, the configuration or the data through the compiler.

A `setting` line sits on the object of a third party account and holds the value the owner wants the vendor to keep. While the vendor holds another value, the behaviour that depends on the setting is `waiting`. A vendor setting that the repository keeps in a file is a `value` with that file. The LLM applies a setting through the vendor's API when one exists, and asks the user to apply it by hand otherwise.

A `decision` line names a role, never a private name. The roles are `owner`, `client`, `vendor` and the agent. An agent signs with the name of the harness it runs in, such as `claude`, `codex`, `kimi` or `opencode`. Any other role can be written in words. A decision that picked one option among several adds `over:` and the option it set aside. A refusal starts with `refused`. A `decision` line sits on the behaviour it constrains, and on the object when it constrains no single behaviour. An answer found by research or measurement is a `decision` line on the object it concerns. A status that the vendor changes over time, such as a store review, stays out of i.

A question the owner has not answered is a `decision` line marked `open`. The person who will answer it signs it, as in `owner: open`. The owner answers on the `answer:` line one level under the question, which the compiler writes empty under every open question:

```
  decision 2026-12-20 owner: open, which currency the shipping fees are in
    answer: euros
```

The compiler keeps every open question of a module in `i/open.i`, each with a `note` that names its file and line, and an `answer:` line can be written there too. At the next compile, the answers written in `i/open.i` go under their questions, the LLM makes the code follow each answer, and 03-record turns each answered question into a settled decision, dated that day: `decision 2026-12-20 owner: the shipping fees are in euros`. The `answer:` line then goes away, and so does the question in `i/open.i`. An approval of a whole proposal confirms everything the proposal listed: one `decision` line on the object names the proposal, and the values it listed lose their `chosen by` ending. A decision known only from a commit message ends with `from` and the commit: `decision 2026-12-17 owner: keep paid routes out of free mode, from gateway@1dc3cda`. When the code of a later commit contradicts an earlier decision or rule, the latest commit prevails: the record drops the old line and writes the new choice, with `over:` and the choice it replaced.

A `task` line records a one off action only when the action left an effect that the code alone cannot explain, such as a change of production data. Routine operations such as cleanups, backups and deploys stay out of i; their commits and pull requests record them. A `task` sits on the object it changed most, and ends with a reference when a commit or a pull request records it. A run that changed several products writes one `task` line in the module of each product it changed, each with the same reference. A `proof check` line indented under a `task` records how its effect was checked.

```
  task 2026-12-16 corrected the estimates of 12 lots of the year end sale
    proof check 2026-12-16 read back the 12 lots on the public lot pages
```

### Machine

```
    code wallet:src/ui/Unlock.tsx useDeviceUnlock
    code wallet:infra/Caddyfile
    proof test e2e/agents.unlock.e2e.ts "asks the phone once with no tap"
    proof check 2026-12-16 unlocked a Pixel emulator with a matching finger
    proof none on a real device: no fingerprint was enrolled
    state merged wallet#33 2026-12-16
    origin session claude 3c37096f 2026-12-16
```

A `code` line starts with the product, then the path, then the symbol. `i/CONTEXT.md` maps each product name to its repository, so i lines never spell a repository's owner or a name that holds a private name. A file with no symbol, such as JSON, a shell script, a page or a configuration file, has no symbol on its line. A record kept in a database is `code database <table or collection> <record>`. A third party account has `code none`. Code that lives outside git has `code none` and a `note` that says where it lives. A `code` line never holds a local path of a machine.

`spec/states.md` defines the forms of `proof` and `state`.

An `origin` line names the agent, its session and the date: `origin session codex 01a2942b 2026-12-20`. A session that ran a model other than the harness's default adds the model at the end: `origin session kimi 7d10c2e4 2026-12-20 model openai/gpt-5.6-sol`. An `origin` line written before agents signed has no agent, and its session is a Claude Code session. A behaviour prompted in one session and built in later ones has one `origin` line per session. A change whose session is unknown has an `origin` line that names its commit: `origin commit cms@975cc50c 2026-12-15`.

## Rules

1. A `then` line says what someone sees. The code and the pull request say how the code does it.
2. Every behaviour has at least one `proof` line and one `state` line per channel it ships through. `spec/states.md` defines channels.
3. Lines are written in the present tense, as they read once the code ships. `because`, `decision` and `task` lines can use the past tense.
4. A `uses` line points one way. When two objects need each other, the part they share becomes a third object that both use.
5. A user removes a behaviour by deleting its lines. The compiler sends the deletion, and the LLM removes the code.
6. A bug fix creates no block of its own. The block states the correct behaviour, and its `state` line names the fix. A fix to a behaviour that had no block creates the block.
7. A block holds the current form of a behaviour and describes today's code, whichever session wrote it. Git holds its earlier forms.
8. Content such as articles, briefs and roadmaps stays out of i. Documentation that ships with the product is an object.
9. The LLM learns how to write i from this specification, and never by copying existing `.i` files.
10. A behaviour goes in the module of the product it belongs to, even when a session for another product changed it.
11. An i line never carries the private name of a third party. A `proof` line whose test title holds one cites another test, or the path alone. The owner's own name can appear in a repository or folder name, in paths and in the table of products in `i/CONTEXT.md`.
12. How the assistant works, such as its tools and its habits, stays out of i. The project's `CLAUDE.md` holds it.
