/**
 * The normaliser turns the JSON lines each harness prints in its headless
 * mode into one shape: `{ type: 'text', text }`, `{ type: 'tool', name, status }`,
 * `{ type: 'usage', inputTokens, outputTokens, costUsd }` and
 * `{ type: 'session', id }`. A line no rule knows gives no event.
 */

function claude(message) {
  const out = [];
  if (message.type === 'system' && message.subtype === 'init' && message.session_id) {
    out.push({ type: 'session', id: message.session_id });
  }
  if (message.type === 'assistant' && !message.parent_tool_use_id) {
    for (const block of message.message?.content ?? []) {
      if (block.type === 'text' && block.text) {
        out.push({ type: 'text', text: block.text });
      } else if (block.type === 'tool_use') {
        out.push({ type: 'tool', name: block.name, status: 'start', detail: toolDetail(block.input) });
      }
    }
  }
  if (message.type === 'result') {
    out.push({
      type: 'usage',
      costUsd: message.total_cost_usd ?? null,
      inputTokens: message.usage?.input_tokens ?? null,
      outputTokens: message.usage?.output_tokens ?? null,
    });
    if (message.is_error) {
      out.push({ type: 'error', message: message.result ?? message.subtype ?? 'error' });
    }
  }
  return out;
}

function codex(message) {
  const out = [];
  if (message.type === 'thread.started' && message.thread_id) {
    out.push({ type: 'session', id: message.thread_id });
  }
  const item = message.item;
  if (item && message.type === 'item.completed' && item.type === 'agent_message' && item.text) {
    out.push({ type: 'text', text: item.text });
  }
  if (item && message.type === 'item.started' && item.type === 'command_execution') {
    out.push({ type: 'tool', name: 'shell', status: 'start', detail: item.command });
  }
  if (item && message.type === 'item.completed' && item.type === 'file_change') {
    out.push({ type: 'tool', name: 'edit', status: 'end', detail: (item.changes ?? []).map((c) => c.path).join(', ') });
  }
  if (message.type === 'turn.completed' && message.usage) {
    out.push({ type: 'usage', costUsd: null, inputTokens: message.usage.input_tokens ?? null, outputTokens: message.usage.output_tokens ?? null });
  }
  if (message.type === 'turn.failed' || message.type === 'error') {
    out.push({ type: 'error', message: message.error?.message ?? message.message ?? 'error' });
  }
  return out;
}

function opencode(message) {
  const out = [];
  const part = message.part ?? message;
  if (message.sessionID && message.type === 'step_start') {
    out.push({ type: 'session', id: message.sessionID });
  }
  if ((message.type === 'text' || part.type === 'text') && part.text) {
    out.push({ type: 'text', text: part.text });
  }
  if (message.type === 'tool_use' || part.type === 'tool') {
    out.push({ type: 'tool', name: part.tool ?? part.name ?? 'tool', status: part.state?.status === 'completed' ? 'end' : 'start', detail: part.state?.title ?? null });
  }
  if (message.type === 'step_finish' && part.tokens) {
    out.push({ type: 'usage', costUsd: part.cost ?? null, inputTokens: part.tokens.input ?? null, outputTokens: part.tokens.output ?? null });
  }
  return out;
}

/** generic reads the output of Kimi and of any harness whose format is not known. It finds text and tool calls by their usual field names. */
function generic(message) {
  const out = [];
  if (message.session_id || message.sessionId) {
    out.push({ type: 'session', id: message.session_id ?? message.sessionId });
  }
  const content = message.message?.content ?? message.content;
  if (typeof content === 'string' && content && (message.role ?? message.type) !== 'user') {
    out.push({ type: 'text', text: content });
  } else if (Array.isArray(content)) {
    for (const block of content) {
      if (block?.type === 'text' && block.text) {
        out.push({ type: 'text', text: block.text });
      }
    }
  } else if (typeof message.text === 'string' && message.text) {
    out.push({ type: 'text', text: message.text });
  }
  for (const call of message.tool_calls ?? message.message?.tool_calls ?? []) {
    out.push({ type: 'tool', name: call.function?.name ?? call.name ?? 'tool', status: 'start' });
  }
  if (message.usage) {
    out.push({ type: 'usage', costUsd: message.usage.cost ?? null, inputTokens: message.usage.input_tokens ?? message.usage.prompt_tokens ?? null, outputTokens: message.usage.output_tokens ?? message.usage.completion_tokens ?? null });
  }
  return out;
}

/** gemini reads Gemini CLI's stream-json. Its replies come as small deltas, which carry `delta` so the printer joins them. */
function gemini(message) {
  const out = [];
  if (message.type === 'init' && message.session_id) {
    out.push({ type: 'session', id: message.session_id });
  }
  if (message.type === 'message' && message.role === 'assistant' && message.content) {
    out.push({ type: 'text', text: message.content, delta: Boolean(message.delta) });
  }
  if (message.type === 'tool_use') {
    out.push({ type: 'tool', name: message.tool_name ?? 'tool', status: 'start', detail: toolDetail(message.parameters) });
  }
  if (message.type === 'error') {
    out.push({ type: 'error', message: message.message ?? 'error' });
  }
  if (message.type === 'result' && message.stats) {
    out.push({ type: 'usage', costUsd: null, inputTokens: message.stats.input_tokens ?? null, outputTokens: message.stats.output_tokens ?? null });
  }
  return out;
}

function toolDetail(input) {
  if (!input || typeof input !== 'object') {
    return null;
  }
  return input.file_path ?? input.path ?? input.command ?? input.pattern ?? null;
}

const FORMATS = { claude, codex, opencode, gemini, generic };

/** normalize returns the events of one output line in a given format. */
export function normalize(format, line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('{')) {
    return trimmed ? [{ type: 'log', text: trimmed }] : [];
  }
  let message;
  try {
    message = JSON.parse(trimmed);
  } catch {
    return [{ type: 'log', text: trimmed }];
  }
  return (FORMATS[format] ?? generic)(message);
}
