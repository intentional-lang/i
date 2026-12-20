# Roadmap

What comes after 0.1.0. Anyone can report a problem or ask for something in the [issues](https://github.com/intentional-lang/i/issues).

## Next

- **The session id of Hermes runs.** When the background recorder runs in Hermes mode, the `origin` line it writes names the session `unknown`. It should name the Hermes session that did the work.
- **Three VS Code settings.** `i.stepByStep` pauses before each agent stage on every compile, `i.customHarnesses` declares a harness the extension does not know, and `i.magpie.url` points at a magpie that does not listen on `127.0.0.1:3425`. Today a project sets the last two as `harnesses` and `magpie` in `i/compiler/compiler.json`, and step by step is the `--step` flag or the Compile step by step item of the i menu.
- **Tests on every push.** The tests run before each release, and nothing runs them on a push or a pull request. A GitHub Actions workflow will run them there too.

## Later

- **Open VSX,** so that Cursor, VSCodium and Windsurf install the extension from their own marketplace.
