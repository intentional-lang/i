#!/usr/bin/env node
/**
 * This file is the i command. `i help` lists what it does.
 */

import fs from 'node:fs';
import path from 'node:path';
import { checkModule, checkModules, formatProblems } from '../src/check.mjs';
import { allAdapters, detect } from '../src/harness/adapters.mjs';
import * as magpie from '../src/magpie.mjs';
import { findRoot, loadModule } from '../src/project.mjs';
import { iCommand, init, installHooks, removeHooks } from '../src/setup.mjs';
import { undo } from '../src/snapshot.mjs';
import { runCompile, runDiff, runImplement, runRecord, runSync } from '../src/stages.mjs';
import { isClean, recordCommit, renderStatus, stagedCheck, status } from '../src/status.mjs';
import { finish, follow, launch, recorderState, withRunLock } from '../src/follow.mjs';
import { writeOpen } from '../src/open.mjs';

const HELP = `i, the compiler of the i language

  i init [--product <name>]   make i/ in this project, and install the hooks
  i check [<folder>]          check the .i files against the rules of i
  i status [<paths>]          show what is out of line between the code and i
  i open                      list the questions that wait for an answer, and write them to i/open.i
  i diff                      stage 01: write the diff of the .i files
  i implement                 stage 02: an agent changes the code
  i record                    stage 03: an agent rewrites the .i files into proper i
  i compile                   stages 01, 02 and 03
  i sync [<paths>]            bring i up to the code, for work done without i
  i undo                      put the code back as it was before the last agent run
  i hooks [--remove]          install or remove the reminders that keep i maintained
  i harnesses                 list the harnesses installed and the models they reach

Options of the agent commands:
  --harness <id>      claude, codex, kimi, opencode, gemini, hermes, or one of compiler.json
  --model <id>        a model of the harness, or any model magpie reaches as magpie/<provider>/<model>
  --base <base>       compiled (default), HEAD, a branch or commit, or code
  --step              pause before each agent stage, so you can edit its input
  --hidden            run the harness in its print mode instead of its own interface
  --stay              keep the harness open once its stage is done
  --branch            make a new branch first; --commit commits after each stage
  --since <commit>    sync: the work after this commit
  --all               sync: every source file, for a project with no i yet
  --json              print one JSON event per line
`;

const BOOLEAN = new Set(['step', 'hidden', 'stay', 'branch', 'commit', 'all', 'json', 'editor', 'staged', 'hook', 'finish', 'remove', 'help', 'quiet']);

function parse(argv) {
  const flags = { paths: [] };
  const words = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg.startsWith('--')) {
      const [key, inline] = arg.slice(2).split('=');
      const name = key.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      if (BOOLEAN.has(name)) {
        flags[name] = true;
      } else {
        flags[name] = inline ?? argv[++index];
      }
    } else if (arg === '-h') {
      flags.help = true;
    } else {
      words.push(arg);
    }
  }
  const [command = 'help', ...rest] = words;
  flags.paths = rest;
  return { command, flags };
}

function printer(flags) {
  if (flags.json || flags.editor) {
    return (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
  }
  let inDelta = false;
  return (event) => {
    if (inDelta && !(event.type === 'text' && event.delta)) {
      // The streamed reply ended, so its line ends before the next event.
      process.stderr.write('\n');
      inDelta = false;
    }
    switch (event.type) {
      case 'diff':
        console.error(event.work ? `01-diff: ${event.changes} changes in ${event.objects} objects, written to ${event.file}` : `01-diff: no change to implement (${event.file})`);
        break;
      case 'stage':
        console.error(event.status === 'running'
          ? `${event.stage}: ${event.harness}${event.model ? ` with ${event.model}` : ''}${event.routed ? ' through magpie' : ''}`
          : `${event.stage}: ${event.status}${event.summary ? `, ${event.summary}` : ''}`);
        break;
      case 'check':
        console.error(event.ok ? `check: clean (${event.counts.objects} objects, ${event.counts.behaviours} behaviours)` : `check: ${event.problems} problems${event.text ? `\n${event.text}` : ''}`);
        break;
      case 'open':
        console.error(`open: ${event.count} ${event.count === 1 ? 'question waits' : 'questions wait'} for an answer, listed in ${event.file}`);
        break;
      case 'areas':
        console.error(`sync: ${event.areas.length} areas\n${event.areas.map((a) => `  ${a.name}: ${a.files} files`).join('\n')}`);
        break;
      case 'text':
        if (event.delta) {
          process.stderr.write(event.text);
          inDelta = true;
          return;
        }
        console.error(event.text);
        break;
      case 'tool':
        console.error(`  ${event.name}${event.detail ? ` ${event.detail}` : ''}`);
        break;
      case 'usage':
        if (event.costUsd) {
          console.error(`  cost: $${event.costUsd.toFixed(4)}`);
        }
        break;
      case 'done':
        console.error(`\n${event.status}${event.summary ? `: ${event.summary}` : ''}`);
        if (event.changed?.length) {
          console.error(`${event.changed.length} files changed:\n${event.changed.map((c) => `  ${c.status} ${c.path}`).join('\n')}\nThey stay unsaved. Review them, or run \`i undo\`.`);
        }
        break;
      case 'error':
        console.error(`  error: ${event.message}`);
        break;
      case 'stage-log':
      case 'log':
        if (!flags.quiet) {
          console.error(event.text);
        }
        break;
      default:
        break;
    }
  };
}

function needModule() {
  const root = findRoot();
  if (!root) {
    throw new Error('no i/ folder here or above; run `i init` first');
  }
  return loadModule(root);
}

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

async function main() {
  const { command, flags } = parse(process.argv.slice(2));
  const emit = printer(flags);
  flags.icmd = iCommand();
  if (flags.help || command === 'help') {
    process.stdout.write(HELP);
    return 0;
  }

  switch (command) {
    case 'init': {
      const root = findRoot() ?? process.cwd();
      const made = init(root, { product: flags.product });
      const hooks = installHooks(root);
      console.error(`i/ is ready for ${made.product}.\nmade: ${made.made.join(', ') || 'nothing, it existed'}\nhooks: ${hooks.join(', ')}\nNext: \`i sync --all\` describes the code that exists, or write objects in i/objects/ and run \`i compile\`.`);
      return 0;
    }
    case 'check': {
      if (flags.paths[0] && !fs.existsSync(path.join(flags.paths[0], 'i', 'objects'))) {
        const result = checkModules(flags.paths[0]);
        console.log(`${result.counts.modules} modules, ${result.counts.objects} objects, ${result.counts.behaviours} behaviours`);
        console.log(result.problems.length ? formatProblems(result.problems) : 'no problems');
        return result.problems.length ? 1 : 0;
      }
      const module = flags.paths[0] ? loadModule(path.resolve(flags.paths[0])) : needModule();
      const result = checkModule(module);
      if (flags.json) {
        emit({ type: 'check', ...result });
      } else {
        console.log(`${result.counts.objects} objects, ${result.counts.behaviours} behaviours`);
        console.log(result.problems.length ? formatProblems(result.problems) : 'no problems');
      }
      return result.problems.length ? 1 : 0;
    }
    case 'open': {
      const module = needModule();
      const { questions, waiting } = writeOpen(module, { slots: !flags.json });
      if (flags.json) {
        emit({ type: 'open', count: waiting, file: 'i/open.i', questions });
      } else {
        console.log(questions.length
          ? questions.map((q) => `i/${q.file}:${q.line}  ${q.role}: ${q.question}${q.answer ? `\n    answer ${q.answer}` : ''}`).join('\n')
          : 'No question waits for an answer.');
      }
      return 0;
    }
    case 'status': {
      const module = needModule();
      if (flags.recordCommit) {
        // The post-commit hook runs this branch. It queues the commit, then lets the background recorder take it.
        if (recordCommit(module, flags.recordCommit) && (module.config.background ?? 'local') !== 'off') {
          launch(module.root);
        }
        return 0;
      }
      if (flags.staged) {
        const result = stagedCheck(module);
        if (!result.stale.length && !result.uncovered.length) {
          return 0;
        }
        const lines = [
          'i: this commit changes code that i describes, without its .i files.',
          ...result.stale.map((s) => `  update ${s.file ?? s.object} for ${s.code.join(', ')}`),
          ...(result.uncovered.length ? [`  no object describes ${result.uncovered.join(', ')}; add one`] : []),
          'Update the .i files as AGENTS.md says and stage them with the code, or run `i sync` later.',
        ];
        console.error(lines.join('\n'));
        return flags.hook && module.config.strict ? 1 : 0;
      }
      const result = status(module, { since: flags.since, paths: flags.paths });
      const recorder = recorderState(module.root);
      if (flags.json) {
        emit({ type: 'status', ...result, clean: isClean(result), recorder });
      } else {
        process.stdout.write(renderStatus(result));
        if (recorder.running) {
          process.stdout.write('\nThe background recorder is writing i now.\n');
        } else if (recorder.last) {
          process.stdout.write(`\nLast round of the background recorder: ${recorder.last}\n`);
        }
      }
      return 0;
    }
    case 'diff': {
      const module = needModule();
      runDiff(module, flags, emit);
      return 0;
    }
    case 'implement':
    case 'record':
    case 'compile': {
      const module = needModule();
      const run = { implement: runImplement, record: runRecord, compile: runCompile }[command];
      return exitFor(await withRunLock(module.root, command, emit, () => run(module, flags, emit)));
    }
    case 'follow': {
      const module = needModule();
      if (flags.finish) {
        return exitFor(finish(module, emit));
      }
      const result = await follow(module, { icmd: flags.icmd, emit });
      return ['done', 'nothing', 'running', 'skipped', 'queued'].includes(result.status) ? 0 : 1;
    }
    case 'sync': {
      let root = findRoot();
      if (!root) {
        if (!flags.all) {
          throw new Error('no i/ folder here or above; run `i sync --all` to describe a project that has no i yet');
        }
        root = process.cwd();
        init(root, { product: flags.product });
        installHooks(root);
      }
      const module = loadModule(root);
      return exitFor(await withRunLock(root, 'sync', emit, () => runSync(module, flags, emit)));
    }
    case 'undo': {
      const module = needModule();
      const changes = undo(module.root);
      console.error(changes.length ? `put back ${changes.length} files as they were before the last agent run` : 'nothing to undo');
      return 0;
    }
    case 'hooks': {
      const root = findRoot() ?? process.cwd();
      if (flags.remove) {
        removeHooks(root);
        console.error('removed the i hooks and instruction blocks');
      } else {
        console.error(`installed: ${installHooks(root).join(', ')}`);
      }
      return 0;
    }
    case 'harnesses':
    case 'models': {
      const root = findRoot();
      const config = root ? loadModule(root).config : {};
      const base = config.magpie ?? magpie.DEFAULT_URL;
      const up = await magpie.running(base);
      const routed = up ? await magpie.models(base).catch(() => []) : [];
      const harnesses = allAdapters(config).map((adapter) => ({
        id: adapter.id,
        label: adapter.label,
        ...detect(adapter),
        models: adapter.suggestions,
      }));
      if (flags.json) {
        emit({ type: 'harnesses', harnesses, magpie: { running: up, installed: magpie.installed(), url: base, models: routed.map((m) => `magpie/${m}`) } });
        return 0;
      }
      for (const h of harnesses) {
        console.log(`${h.installed ? 'yes' : 'no '} ${h.id.padEnd(9)} ${h.installed ? h.version : 'not installed'}${h.models.length ? `   native: ${h.models.join(', ')}` : ''}`);
      }
      console.log(up
        ? `\nmagpie runs at ${base} and reaches ${routed.length} models; any of them runs on any harness as magpie/<id>`
        : `\nmagpie is ${magpie.installed() ? 'installed and stopped' : 'not installed'}; a model that is not native to its harness needs it (${magpie.INSTALL})`);
      if (command === 'models' && routed.length) {
        console.log(routed.map((m) => `  magpie/${m}`).join('\n'));
      }
      return 0;
    }
    default:
      process.stderr.write(`unknown command ${command}\n\n${HELP}`);
      return 1;
  }
}

function exitFor(result) {
  return ['done', 'nothing'].includes(result?.status) ? 0 : 1;
}

main().then((code) => {
  process.exitCode = code;
}, (error) => {
  console.error(`i: ${error.message}`);
  process.exitCode = 1;
});
