/**
 * magpie is the router between harnesses and models. It runs on the user's
 * computer, speaks the Anthropic, OpenAI and Gemini APIs, and holds the
 * user's accounts. The compiler finds it, starts it when it is installed and
 * stopped, and lists its models. Each adapter points its harness at magpie
 * in a config of its own for the run.
 * The magpie source is at https://github.com/yetone/magpie. Its license is MIT.
 */

import { spawn, spawnSync } from 'node:child_process';

export const DEFAULT_URL = 'http://127.0.0.1:3425';
/** KEY is the key the compiler sends, so magpie's Usage page shows its calls under "i". */
export const KEY = 'magpie-i';
/** KEY_ENV names the environment variable the agent configs read the key from. */
export const KEY_ENV = 'I_MAGPIE_KEY';
export const INSTALL = 'curl -fsSL https://usemagpie.ai/install.sh | sh';

const headers = { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };

async function getJson(url, options = {}) {
  const response = await fetch(url, { ...options, headers, signal: AbortSignal.timeout(options.timeoutMs ?? 5000) });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`${url}: HTTP ${response.status} ${body.slice(0, 300)}`);
  }
  return response.json();
}

/** running tells whether magpie answers at this address. */
export async function running(base = DEFAULT_URL) {
  try {
    const response = await fetch(`${base}/api/hello`, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch {
    return false;
  }
}

export function installed() {
  return spawnSync('magpie', ['--version'], { stdio: 'ignore' }).status === 0;
}

/**
 * The compiler calls this before a routed run. When magpie is installed and stopped, the
 * compiler starts `magpie serve` in the background. When it is missing, the
 * error says how to install it, and the compiler installs nothing itself.
 */
export async function ensure(base = DEFAULT_URL) {
  if (await running(base)) {
    return;
  }
  if (!installed()) {
    throw new Error(`this harness and model need magpie, the router that joins any model to any harness, and magpie is not installed. Install it with:\n  ${INSTALL}\nthen run the command again. See https://github.com/yetone/magpie`);
  }
  const child = spawn('magpie', ['serve'], { detached: true, stdio: 'ignore' });
  child.unref();
  for (let i = 0; i < 40; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    if (await running(base)) {
      return;
    }
  }
  throw new Error(`magpie serve started but ${base} does not answer`);
}

/** models lists the model ids that magpie can reach. Each id reads `provider/model`. */
export async function models(base = DEFAULT_URL) {
  const body = await getJson(`${base}/v1/models`);
  return (body.data ?? []).map((model) => model.id).filter(Boolean).sort();
}
