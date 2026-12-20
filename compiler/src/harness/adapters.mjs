/**
 * This module lists the harnesses the compiler can drive. An adapter knows
 * how to start its harness in a folder, in two ways:
 *
 * - visible: the adapter opens the harness's own interactive interface, which
 *   the user watches and can type into. This is the default.
 * - hidden: the adapter starts the harness's print mode, whose JSON lines
 *   become events.
 *
 * A model is native when the harness reaches it with its own login. Any
 * other model goes through magpie, and a model written `magpie/<id>`
 * always does. Each harness runs in its least asking mode.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KEY, KEY_ENV } from '../magpie.mjs';

const tomlString = (value) => JSON.stringify(String(value));

function claudeRoute(route, model) {
  return {
    ANTHROPIC_BASE_URL: route.base,
    ANTHROPIC_AUTH_TOKEN: KEY,
    ANTHROPIC_MODEL: model,
    ANTHROPIC_DEFAULT_OPUS_MODEL: model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
    CLAUDE_CODE_SUBAGENT_MODEL: model,
  };
}

function codexRoute(route) {
  return [
    '-c', 'model_provider="i-magpie"',
    '-c', 'model_providers.i-magpie.name="magpie"',
    '-c', `model_providers.i-magpie.base_url=${tomlString(`${route.base}/v1`)}`,
    '-c', `model_providers.i-magpie.env_key=${tomlString(KEY_ENV)}`,
    '-c', 'model_providers.i-magpie.wire_api="responses"',
  ];
}

/** kimiHome returns the folder Kimi Code keeps its settings in. It looks for that folder the way Kimi itself does. */
function kimiHome() {
  if (process.env.KIMI_CODE_HOME) {
    return process.env.KIMI_CODE_HOME;
  }
  return path.join(os.homedir(), '.kimi-code');
}

/**
 * kimiRunHome builds a Kimi home for one run. It links in the user's own files
 * and writes a config that adds magpie as a provider and the model as
 * `i/<model>`. It copies the user's own config file and never edits it.
 */
function kimiRunHome(runDir, route, model) {
  const own = kimiHome();
  const home = path.join(runDir, 'kimi-home');
  fs.mkdirSync(home, { recursive: true });
  let config = '';
  if (fs.existsSync(own)) {
    for (const entry of fs.readdirSync(own)) {
      if (entry === 'config.toml') {
        config = fs.readFileSync(path.join(own, entry), 'utf8');
      } else if (!fs.existsSync(path.join(home, entry))) {
        fs.symlinkSync(path.join(own, entry), path.join(home, entry));
      }
    }
  }
  const alias = `i/${model}`;
  const tables = [
    '',
    '[providers."i-magpie"]',
    'type = "kimi"',
    `base_url = ${tomlString(`${route.base}/v1`)}`,
    `api_key = ${tomlString(KEY)}`,
    '',
    `[models.${tomlString(alias)}]`,
    'provider = "i-magpie"',
    `model = ${tomlString(model)}`,
    'max_context_size = 128000',
    'capabilities = ["tool_use"]',
    '',
  ].join('\n');
  const head = /^\s*default_model\s*=/m.test(config) ? '' : `default_model = ${tomlString(alias)}\n`;
  fs.writeFileSync(path.join(home, 'config.toml'), `${head}${config}\n${tables}`);
  return { home, alias };
}

const stripPrefix = (model, prefix) => (model?.startsWith(prefix) ? model.slice(prefix.length) : model);

export const ADAPTERS = {
  claude: {
    id: 'claude',
    bin: 'claude',
    label: 'Claude Code',
    format: 'claude',
    suggestions: ['opus', 'sonnet', 'haiku', 'fable'],
    native: (model) => !model || /^(anthropic\/)?(claude|opus|sonnet|haiku|fable|default|best)/i.test(model),
    async launch({ prompt, model, route, hidden, sessionId, runDir }) {
      const m = route ? model : stripPrefix(model, 'anthropic/');
      const modelArgs = m ? ['--model', m] : [];
      // A wrapper around claude, such as a profile switcher, can clear ANTHROPIC_BASE_URL; settings passed to Claude Code itself still apply.
      const routeArgs = [];
      if (route) {
        const file = path.join(runDir, 'claude-settings.json');
        fs.writeFileSync(file, JSON.stringify({ env: claudeRoute(route, m) }, null, 2));
        routeArgs.push('--settings', file);
      }
      const common = ['--permission-mode', 'auto', ...routeArgs, ...modelArgs, '--session-id', sessionId];
      return {
        command: 'claude',
        args: hidden ? ['-p', prompt, ...common, '--output-format', 'stream-json', '--verbose'] : [...common, prompt],
        env: route ? claudeRoute(route, m) : {},
      };
    },
  },
  codex: {
    id: 'codex',
    bin: 'codex',
    label: 'Codex',
    format: 'codex',
    suggestions: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna'],
    native: (model) => !model || /^(openai\/)?(gpt|o\d)/i.test(model),
    async launch({ prompt, model, route, hidden }) {
      const m = route ? model : stripPrefix(model, 'openai/');
      const modelArgs = m ? ['-m', m] : [];
      const routeArgs = route ? codexRoute(route) : [];
      return {
        command: 'codex',
        args: hidden
          ? ['exec', '--json', '--approve-for-me', '--skip-git-repo-check', ...routeArgs, ...modelArgs, prompt]
          : ['--approve-for-me', ...routeArgs, ...modelArgs, prompt],
        env: route ? { [KEY_ENV]: KEY } : {},
      };
    },
  },
  kimi: {
    id: 'kimi',
    bin: 'kimi',
    label: 'Kimi Code',
    format: 'generic',
    suggestions: ['kimi-for-coding'],
    native: (model) => !model || /^(moonshot\/|kimi-code\/)?(kimi|k\d)/i.test(model),
    async launch({ prompt, model, route, hidden, runDir, canType }) {
      let env = {};
      let m = model;
      if (route) {
        const own = kimiRunHome(runDir, route, model);
        env = { KIMI_CODE_HOME: own.home };
        m = own.alias;
      }
      const modelArgs = m ? ['-m', m] : [];
      // Kimi's prompt mode runs without asking and refuses --auto; its interface takes --auto and a typed prompt.
      if (hidden) {
        return { command: 'kimi', args: ['-p', prompt, ...modelArgs, '--output-format', 'stream-json'], env };
      }
      if (canType) {
        return { command: 'kimi', args: ['--auto', ...modelArgs], env, typePrompt: prompt };
      }
      return { command: 'kimi', args: ['-p', prompt, ...modelArgs], env };
    },
  },
  opencode: {
    id: 'opencode',
    bin: 'opencode',
    label: 'OpenCode',
    format: 'opencode',
    suggestions: [],
    native: (model) => !model || !model.startsWith('magpie/'),
    async launch({ prompt, model, route, hidden, runDir }) {
      let env = {};
      let m = model;
      if (route) {
        // This run gets one provider that points at magpie; OpenCode adds it to the person's own config.
        const target = path.join(runDir, 'opencode.json');
        fs.writeFileSync(target, JSON.stringify({
          $schema: 'https://opencode.ai/config.json',
          provider: {
            'i-magpie': {
              npm: '@ai-sdk/openai-compatible',
              name: 'magpie',
              options: { baseURL: `${route.base}/v1`, apiKey: `{env:${KEY_ENV}}` },
              models: { [model]: { name: model, tool_call: true } },
            },
          },
        }, null, 2));
        env = { OPENCODE_CONFIG: target, [KEY_ENV]: KEY };
        m = `i-magpie/${model}`;
      }
      const modelArgs = m ? ['--model', m] : [];
      return {
        command: 'opencode',
        args: hidden ? ['run', '--auto', ...modelArgs, '--format', 'json', prompt] : ['--auto', ...modelArgs, '--prompt', prompt],
        env,
      };
    },
  },
  gemini: {
    id: 'gemini',
    bin: 'gemini',
    label: 'Gemini CLI',
    format: 'gemini',
    suggestions: ['gemini-3-pro'],
    native: (model) => !model || /^(google\/)?gemini/i.test(model),
    async launch({ prompt, model, route, hidden, runDir }) {
      const m = route ? stripPrefix(model, 'magpie/') : stripPrefix(model, 'google/');
      const modelArgs = m ? ['-m', m] : [];
      // The user asked for the run in this folder, so Gemini CLI trusts it for this run.
      let env = { GEMINI_CLI_TRUST_WORKSPACE: 'true' };
      if (route) {
        // Gemini CLI goes by the sign-in its settings select, so a routed run gets settings of its own that select a key.
        const home = path.join(runDir, 'gemini-home');
        fs.mkdirSync(path.join(home, '.gemini'), { recursive: true });
        fs.writeFileSync(path.join(home, '.gemini', 'settings.json'), JSON.stringify({ security: { auth: { selectedType: 'gemini-api-key' } } }, null, 2));
        env = { ...env, GEMINI_CLI_HOME: home, GOOGLE_GEMINI_BASE_URL: route.base, GEMINI_API_KEY: KEY, GEMINI_DEFAULT_AUTH_TYPE: 'gemini-api-key' };
      }
      return {
        command: 'gemini',
        args: hidden
          ? [...modelArgs, '-p', prompt, '--approval-mode', 'yolo', '--output-format', 'stream-json']
          : [...modelArgs, '--approval-mode', 'yolo', '-i', prompt],
        env,
      };
    },
  },
  hermes: {
    id: 'hermes',
    bin: 'hermes',
    label: 'Hermes',
    format: 'generic',
    suggestions: [],
    native: (model) => !model || !model.startsWith('magpie/'),
    async launch({ prompt, model, route, hidden, runDir, canType }) {
      const m = route ? stripPrefix(model, 'magpie/') : model;
      let env = {};
      let providerArgs = [];
      if (route) {
        // Hermes reads its providers from config.yaml, so a routed run gets a Hermes home of its own that names magpie.
        const home = path.join(runDir, 'hermes-home');
        fs.mkdirSync(home, { recursive: true });
        fs.writeFileSync(path.join(home, 'config.yaml'), [
          'model:',
          '  provider: i-magpie',
          `  default: ${JSON.stringify(m)}`,
          'providers:',
          '  i-magpie:',
          '    name: magpie',
          `    base_url: ${JSON.stringify(`${route.base}/v1`)}`,
          `    key_env: ${KEY_ENV}`,
          '',
        ].join('\n'));
        env = { HERMES_HOME: home, [KEY_ENV]: KEY };
        providerArgs = ['--provider', 'i-magpie'];
      }
      const modelArgs = m ? ['-m', m] : [];
      if (hidden) {
        return { command: 'hermes', args: [...providerArgs, ...modelArgs, '--yolo', '-z', prompt], env };
      }
      if (!canType) {
        return { command: 'hermes', args: ['chat', ...providerArgs, ...modelArgs, '--yolo', '-q', prompt], env };
      }
      return { command: 'hermes', args: ['chat', ...providerArgs, ...modelArgs, '--yolo'], env, typePrompt: prompt };
    },
  },
};

/**
 * customAdapter builds the adapter of a harness that the user declares in
 * `compiler.json` under `harnesses`. A declaration looks like
 * `{ "visible": ["tool", "{prompt}"], "hidden": ["tool", "run", "{prompt}"], "format": "generic" }`.
 * The placeholders are `{prompt}`, `{model}`, `{baseUrl}` and `{key}`.
 */
export function customAdapter(id, spec) {
  const fill = (args, values) => args.map((arg) => arg.replace(/\{(prompt|model|baseUrl|key)\}/g, (_, key) => values[key] ?? ''));
  return {
    id,
    bin: (spec.visible ?? spec.hidden)[0],
    label: spec.label ?? id,
    format: spec.format ?? 'generic',
    suggestions: spec.models ?? [],
    native: (model) => spec.native !== false && !model?.startsWith('magpie/'),
    async launch({ prompt, model, route, hidden }) {
      const argv = fill(hidden ? spec.hidden ?? spec.visible : spec.visible ?? spec.hidden, {
        prompt, model, baseUrl: route ? `${route.base}/v1` : '', key: route ? KEY : '',
      });
      return { command: argv[0], args: argv.slice(1), env: route ? { [KEY_ENV]: KEY } : {} };
    },
  };
}

export function adapterFor(id, config = {}) {
  if (config.harnesses?.[id]) {
    return customAdapter(id, config.harnesses[id]);
  }
  const adapter = ADAPTERS[id];
  if (!adapter) {
    throw new Error(`unknown harness ${id}; the harnesses are ${[...Object.keys(ADAPTERS), ...Object.keys(config.harnesses ?? {})].join(', ')}`);
  }
  return adapter;
}

export function allAdapters(config = {}) {
  return [
    ...Object.values(ADAPTERS),
    ...Object.entries(config.harnesses ?? {}).map(([id, spec]) => customAdapter(id, spec)),
  ];
}

/** detect tells whether a harness is installed, and returns its version. */
export function detect(adapter) {
  const result = spawnSync(adapter.bin, ['--version'], { encoding: 'utf8', timeout: 15000 });
  if (result.error || result.status !== 0) {
    return { installed: false, version: null };
  }
  return { installed: true, version: (result.stdout || result.stderr).trim().split('\n')[0] };
}

/** needsRoute tells whether a pair runs through magpie. */
export function needsRoute(adapter, model) {
  return Boolean(model) && (model.startsWith('magpie/') || !adapter.native(model));
}
