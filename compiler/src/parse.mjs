/**
 * The parser turns i text into a tree of lines. Each line is one keyword and its free
 * text; two spaces of indentation put a line inside the line above it.
 */

export const KEYWORDS = Object.freeze([
  'object', 'is', 'uses', 'behaviour',
  'when', 'and', 'or', 'then', 'because',
  'rule', 'value', 'setting', 'decision', 'answer', 'task', 'note',
  'code', 'proof', 'state', 'origin',
]);

/** MACHINE lists the keywords the LLM owns and keeps true. */
export const MACHINE = Object.freeze(['code', 'proof', 'state', 'origin']);

const KEYWORD_SET = new Set(KEYWORDS);
const MACHINE_SET = new Set(MACHINE);

export function isMachine(keyword) {
  return MACHINE_SET.has(keyword);
}

/**
 * @typedef {Object} Line
 * @property {string} keyword
 * @property {string} text      the free text after the keyword
 * @property {number} indent    spaces before the keyword
 * @property {number} number    1 based line number
 * @property {boolean} known    whether the keyword is one of the 20
 * @property {Line[]} children
 */

/** lines returns every line of a source in order and nests none of them. */
export function lines(source) {
  const out = [];
  source.split(/\r?\n/).forEach((raw, index) => {
    if (!raw.trim()) {
      return;
    }
    const indent = raw.length - raw.trimStart().length;
    const body = raw.trim();
    const space = body.search(/\s/);
    const word = space === -1 ? body : body.slice(0, space);
    // `answer` is the one keyword written with a colon: `answer: euros`.
    const keyword = word === 'answer:' ? 'answer' : word;
    const text = space === -1 ? '' : body.slice(space).trim();
    out.push({ keyword, text, indent, number: index + 1, known: KEYWORD_SET.has(keyword), colon: word.endsWith(':'), raw, children: [] });
  });
  return out;
}

/** tree returns the top level lines and nests the lines under each one by indentation. */
export function tree(source) {
  const roots = [];
  const stack = [];
  for (const line of lines(source)) {
    while (stack.length && stack.at(-1).indent >= line.indent) {
      stack.pop();
    }
    (stack.length ? stack.at(-1).children : roots).push(line);
    stack.push(line);
  }
  return roots;
}

/** nameOf returns the first word of a line's text, such as a behaviour's or a value's name. */
export function nameOf(line) {
  return line.text.split(/\s+/)[0] ?? '';
}

/**
 * identity returns the block identity of a line under an object. A behaviour
 * and a value keep their identity when their text changes. Every other line's
 * identity is its own text.
 */
export function identity(line) {
  if (line.keyword === 'behaviour' || line.keyword === 'value') {
    return `${line.keyword} ${nameOf(line)}`;
  }
  return `${line.keyword} ${line.text}`;
}

/** parseObject parses one `.i` file into its object line and the blocks under it. */
export function parseObject(source) {
  const roots = tree(source);
  const object = roots.find((line) => line.keyword === 'object') ?? null;
  return {
    name: object ? nameOf(object) : null,
    object,
    roots,
    blocks: object ? object.children : [],
  };
}

/** render returns the text of a line and its children as it would be written back. */
export function render(line, depth = 0) {
  const own = `${'  '.repeat(depth)}${line.keyword === 'answer' ? 'answer:' : line.keyword}${line.text ? ` ${line.text}` : ''}`;
  return [own, ...line.children.map((child) => render(child, depth + 1))].join('\n');
}
