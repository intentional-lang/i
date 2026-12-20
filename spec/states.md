# States, references and proofs

This file defines the `state` and `proof` lines of an i block. `spec/language.md` defines the other keywords.

## States

A behaviour moves through these states. The LLM moves it, and each step writes a new `state` line in place of the old one.

| State | The behaviour |
|---|---|
| `prompted` | exists in i, and no code implements it yet |
| `coded` | has code that nobody has approved yet |
| `accepted` | has code the owner approved |
| `pushed` | has code on a remote branch |
| `merged` | has code on the main branch |
| `deployed` | runs in production |
| `released` | is published as a package, an app build or a store submission |
| `waiting` | cannot move until someone acts; the line says who and why |

A user who edits a behaviour sets it back to `prompted`. A behaviour that runs on a server reaches `deployed`. A behaviour shipped as a package or an app reaches `released`. A behaviour can stay at `merged` when nothing deploys it.

A behaviour of a third party account reaches `deployed production` once its setting is live on the vendor's side, whether the LLM or a person applied it.

`waiting` also covers code that is merged but not yet seen: production running an older copy of the code, a site deployed but reachable only on a fallback domain, or an app build in a store review (`waiting vendor: chrome-web-store reviews 0.1.9`). The line says what blocks it. The build reaches `released` once the store publishes it.

A behaviour whose commits reached the main branch with no record of a deploy stays `merged`. Where the compiler can read the version running in production, it compares that version with the main branch and moves the behaviour to `deployed`.

## Channels

A channel is a way a behaviour reaches the people who see it: a server, a package registry, an app store. A behaviour that ships through two channels, such as an SDK released on npm and a site deployed on a server, has one `state` line per channel.

## References

A `state` line names where the behaviour is, then the date. The date is the day the behaviour became visible in that state; when a deploy and a data change fall on different days, the later day counts.

| Form | Meaning |
|---|---|
| `<product>#33` | a pull request |
| `<product>@cf0be8b` | a commit, when no pull request exists |
| `<registry> <name> <version>` | a release on a registry or a store: `npm @scope/package 0.1.8`, `chrome-web-store acme-wallet 0.1.9`, `mcp-registry acme-server 1.2.0` |
| `production` | a deploy with no other reference |

The product is the name that `i/CONTEXT.md` maps to a repository. A `state` line can list several references of any kind, in order. `deployed` and `released` take the same references as `merged`.

```
    state prompted 2026-12-19
    state coded 2026-12-19
    state merged cms@cc681c1f 2026-11-27
    state merged wallet#32 wallet#33 2026-12-16
    state deployed cms#93 2026-12-17
    state deployed production 2026-12-17
    state released npm @acme/sdk 0.1.8 npm @acme/react 0.1.8 2026-11-24
    state released chrome-web-store acme-wallet 0.1.9 2026-11-26
    state waiting owner: point the domain to the new server
```

Code that lives outside git has `state coded` with no reference.

## Proofs

A `proof` line takes one of three forms.

| Form | Use |
|---|---|
| `proof test <path> "<test title>"` | an automated test; the title names one test when the file holds several |
| `proof check <date> <what was checked>` | a check by hand, a live run or a measurement |
| `proof none <reason>` | nobody checked the behaviour |

The path of a test uses the `product:path` form of `code` lines when the module covers several repositories. A check that only the owner ran and reported names the owner.

```
    proof test gateway:src/free/free.test.js "spends every route before it answers 429"
    proof check 2026-12-16 a Gemini plan answered after an account switch
    proof check 2026-11-24 owner: dictation in Hebrew and Arabic works on a real account
    proof none on iPhone: no device was at hand
```

A behaviour can have several `proof` lines. A test proof is preferred over a check, and a check over none.

## Drift

The code can change after the i block was written, for example when a later session edits the same file. The compiler compares each `code` line with the main branch. A block whose code changed with no matching change in i is flagged as drifted, and the LLM either updates the block or reports the conflict to the owner. A later commit that contradicts a `decision` line always goes to the owner.
