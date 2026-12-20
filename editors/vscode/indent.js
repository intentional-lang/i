// When a person types the keyword that opens an i line, the line moves to the
// depth that keyword takes: `object` at the margin, the lines of an object two
// spaces in, and the lines of a behaviour, or the proof of a task, four spaces in.

const OBJECT_LEVEL = new Set(['is', 'uses', 'behaviour']);
const BEHAVIOUR_LEVEL = new Set(['when', 'then', 'and', 'or', 'because']);
const EITHER_LEVEL = new Set(['rule', 'value', 'setting', 'decision', 'note', 'code', 'proof', 'state', 'origin']);
const OPENS_BLOCK = new Set(['behaviour', 'task']);

const indentOf = (line) => line.length - line.trimStart().length;
// `answer:` is the one keyword written with a colon.
const keywordOf = (line) => line.trim().split(/\s+/)[0].replace(/^answer:$/, 'answer');

/** openBlock returns the keyword of the behaviour or task that the line at `row` continues, or null after a blank line. */
function openBlock(lines, row) {
  for (let r = row - 1; r >= 0; r -= 1) {
    const line = lines[r];
    if (!line.trim()) {
      return null;
    }
    if (indentOf(line) <= 2) {
      const keyword = keywordOf(line);
      return OPENS_BLOCK.has(keyword) ? keyword : null;
    }
  }
  return null;
}

/** decisionAbove returns the depth under the decision just above the line at `row`, or null when there is none. */
function decisionAbove(lines, row) {
  for (let r = row - 1; r >= 0 && lines[r].trim(); r -= 1) {
    if (keywordOf(lines[r]) === 'decision') {
      return indentOf(lines[r]) + 2;
    }
  }
  return null;
}

/** targetIndent returns the spaces the line at `row` takes for the keyword it starts with, or null to leave it. */
function targetIndent(lines, row) {
  const keyword = keywordOf(lines[row]);
  if (keyword === 'object') {
    return 0;
  }
  if (keyword === 'answer') {
    return decisionAbove(lines, row);
  }
  if (OBJECT_LEVEL.has(keyword)) {
    return 2;
  }
  const block = openBlock(lines, row);
  if (BEHAVIOUR_LEVEL.has(keyword)) {
    return block === 'behaviour' ? 4 : null;
  }
  if (keyword === 'task') {
    return 2;
  }
  if (EITHER_LEVEL.has(keyword)) {
    const inside = block === 'behaviour' || (block === 'task' && keyword === 'proof');
    return inside ? 4 : 2;
  }
  return null;
}

/** register makes VS Code move a line to its depth when the space after its first word is typed. */
function register(vscode) {
  return vscode.languages.registerOnTypeFormattingEditProvider('i', {
    provideOnTypeFormattingEdits(document, position) {
      const text = document.lineAt(position.line).text;
      const typed = text.slice(0, position.character);
      if (!/^\s*\S+ $/.test(typed)) {
        return [];
      }
      const lines = Array.from({ length: position.line + 1 }, (_, r) => document.lineAt(r).text);
      const want = targetIndent(lines, position.line);
      const have = indentOf(text);
      if (want === null || want === have) {
        return [];
      }
      return [vscode.TextEdit.replace(new vscode.Range(position.line, 0, position.line, have), ' '.repeat(want))];
    },
  }, ' ');
}

module.exports = { register, targetIndent };
