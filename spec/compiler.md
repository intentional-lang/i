# The compiler

This file defines how the compiler turns an edit of a `.i` file into code, and how it brings i up to code written without it. `spec/organisation.md` defines the stage folders. The compiler lives in `compiler/` of the i repository and runs as the `i` command.

## Commands

| Command | What it does |
|---|---|
| `i init` | makes `i/` in a project and installs the hooks |
| `i check` | checks the `.i` files against the rules a program can verify |
| `i status` | lists what is out of line between the code and i |
| `i diff` | runs stage `01-diff` |
| `i implement` | runs stage `02-implement` |
| `i record` | runs stage `03-record` after an implement run |
| `i compile` | runs the three stages in order |
| `i sync` | runs stage `03-record` over code that i does not describe |
| `i undo` | puts the code back as it was before the last agent run |
| `i hooks` | installs or removes the reminders of the section "Work done without the compiler" |
| `i harnesses` | lists the harnesses installed and the models they reach |

## The state of the code

The compiler works on the code as it is: saved or not, committed or not, on any branch or worktree. It needs no clean tree, and it neither switches branches nor stashes.

The compiler keeps snapshots of the working folder. A snapshot holds every file git would keep, including untracked files. The compiler builds it with a temporary index, so the person's index, branch and history stay as they were. Each worktree keeps its own snapshots under `refs/worktree/i/`:

| Snapshot | The working folder |
|---|---|
| `compiled` | at the end of the last compile or sync |
| `before` | just before the last agent run |

A folder without git keeps copies of its files under `.i/snapshots/`.

The base of a compile is what the `.i` files are compared with:

| Base | The `.i` files are compared with |
|---|---|
| `compiled` | the last compile, even one that was never committed; the last commit when nothing was compiled yet |
| `HEAD`, a branch, a commit | that commit |
| `code` | the code itself: the agent reads each object and its code, and implements every difference |

The code an agent writes stays as unsaved changes. `--branch` makes a branch first, and `--commit` commits after each stage. The compiler does not push.

## Stages

1. **`01-diff`.** The compiler parses both versions of each changed `.i` file into blocks. A block whose lines owned by people changed is a change to implement. A block where only `code`, `proof`, `state` or `origin` lines changed is drift. Machine lines typed along with a change, such as a `state coded` line an editor's suggestion added to a new behaviour, are listed apart as unchecked, and stage 03 writes them again from the code. No model runs in this stage.
2. **`02-implement`.** An agent reads `diff.md`, the blocks it names, their code and the objects they use, changes the code, runs the tests and writes `plan.md`.
3. **`03-record`.** An agent writes the machine lines, rewrites the lines people wrote into proper i without changing what they ask, and lists every reworded line in `report.md`. The compiler then runs `i check`. While problems remain, the compiler gives them back to the agent, for at most three rounds.

Every agent stage ends when the agent writes `output/done.json`:

```json
{ "status": "done", "summary": "one sentence" }
```

The status is `done` or `blocked`. The compiler writes `stopped` when the person closes the harness first.

## Sync

`i sync` brings i up to the code:

- **Code with no object:** a source file that no `code` line and no code folder of `i/CONTEXT.md` reaches. The compiler leaves out tests, generated files, lockfiles and manifests. `i/compiler/sync-ignore` lists more paths to leave out, with one path on each line.
- **Unrecorded work:** unsaved changes, commits of the queue and, with `--since`, the commits after a commit that changed code without the `.i` files of its objects.
- **Drift:** a `code` line whose file or symbol is gone.

The compiler groups these paths into areas by folder, and runs one agent per area with the sync case of `03-record/CONTEXT.md`. The agent reads the code, its tests, its history and the session logs on the machine to find the prompts behind the work. `i sync --all` on a project with no `i/` runs `i init` first.

## Harnesses and models

A harness is the program that runs the agent: Claude Code, Codex, Kimi Code, OpenCode, Gemini CLI, Hermes, or any program declared in `compiler.json`. The prompt is the same for every harness: it names the stage's `CONTEXT.md`, which holds the instructions.

By default a harness runs in its own interface, in a terminal the person sees and can type into. `--hidden` runs it in its print mode, and the compiler shows its events instead. Each harness runs in the mode where it asks least: `auto` for Claude Code, `--approve-for-me` for Codex, `--auto` for Kimi Code and OpenCode.

A model is native to a harness when the harness reaches it with its own login. Every other model runs through magpie (https://github.com/yetone/magpie), a router on the person's computer that speaks the APIs of Anthropic, OpenAI and Google and holds the person's accounts. A model written `magpie/<provider>/<model>` always runs through magpie. For each run, the compiler points the harness at magpie in a configuration of its own and leaves the person's agent settings as they were. When magpie is installed and stopped, the compiler starts it. When magpie is missing, the compiler prints the command that installs it and stops. The person runs the install.

`i/compiler/compiler.json` holds the defaults:

```json
{
  "harness": "kimi",
  "model": "codex/gpt-6.2-sol",
  "base": "compiled",
  "hidden": false,
  "strict": false,
  "background": "local",
  "privateNames": [],
  "harnesses": {
    "mytool": { "visible": ["mytool", "{prompt}"], "hidden": ["mytool", "run", "--json", "{prompt}"] }
  }
}
```

A declared harness can use the placeholders `{prompt}`, `{model}`, `{baseUrl}` and `{key}`. `privateNames` lists words that `i check` refuses in an i line.

## Work done without the compiler

A person can work in any harness and commit without running the compiler. i keeps up with that work in the background. Nobody has to run anything for it. `i init` installs two layers:

1. **Instruction files.** A block in `AGENTS.md`, which most harnesses read, tells the agent that the project keeps its intent in i and that a recorder follows its commits. The agent may update a `.i` file in the same commit as its code. When it does not, its work goes on and the recorder writes the file. `CLAUDE.md` and `GEMINI.md` point to the block.
2. **The background recorder.** After a commit that changed code without the `.i` files of its objects, the post-commit hook adds the commit to a queue and starts the recorder, then returns at once. The recorder waits until the commits stop for 20 seconds, so a series of commits makes one round. Then an agent records the queued commits in i with the sync case of `03-record/CONTEXT.md`, the check runs, and the recorder commits the `.i` files on top as `i: record <commits>`. `i init` adds the hook's lines to the existing hooks, husky ones included. Markers surround the lines, so `i hooks --remove` takes them out again.

The recorder stays out of the way of the person's work:

- One recorder runs per worktree. A commit made during a round joins the queue, and the recorder takes it in its next round.
- A compile or a sync that starts during a round waits for the round to end, and the recorder skips a round while a compile or a sync runs.
- The recorder skips a round during a rebase, a merge, a cherry-pick, a revert or a bisect, on a detached HEAD, and while `i/` holds changes nobody committed. The queue stays, and the next commit starts the recorder again.
- When the branch changes during a round, the recorder leaves its `.i` changes unsaved.
- The recorder carries its `.i` files into the `compiled` snapshot, so the next compile takes them for recorded lines.

The `background` setting of `compiler.json` names who runs the recorder's agent:

| `background` | The agent |
|---|---|
| `local` (default) | the harness and model of `compiler.json`, in its print mode; the log is in git's folder, `i/follow.log` |
| `hermes` | a Hermes Agent session: the recorder puts a task on the Hermes kanban board for the profile `hermesProfile`, in the project folder, and the Hermes dispatcher runs it; the session ends with `i follow --finish`, which checks i, commits the `.i` files and empties the queue |
| `off` | nobody; the queue waits for `i sync` |

When `strict` is true, a pre-commit hook refuses a commit whose code needs `.i` files that are not staged.

An `i` skill, installed for the harnesses that load skills, lets a person say "update i" in any session.
