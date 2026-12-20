/**
 * Open questions are `decision` lines marked `open`: a choice that waits for a person.
 * A person answers with an `answer:` line under the question, in the object's file or in
 * `i/open.i`, where the compiler gathers every question with a `note` that names its file
 * and line. At compile, answers typed in `i/open.i` go under their question, the agent
 * implements them, and 03-record turns each answered question into a settled decision.
 */

import fs from 'node:fs';
import path from 'node:path';
import { listIFiles } from './project.mjs';
import { nameOf, tree } from './parse.mjs';

const OPEN = /^(?<date>\d{4}-\d{2}-\d{2})\s+(?<role>[^:]+):\s*open\b[,:]?\s*(?<question>.*)$/;
const WHERE = /(?<file>objects\/\S+\.i):(?<line>\d+)/;
const DECISION = /^(\s*)decision\s+(.*)$/;

/** isOpen tells whether the text of a `decision` line is an open question. */
export const isOpen = (text) => OPEN.test(text);

const answerOf = (line) => line.children.find((child) => child.keyword === 'answer')?.text.trim() || null;

/** questionsIn returns the open decisions of one `.i` source, each with its 1 based line, its block and its answer if one is written. */
export function questionsIn(source) {
  const out = [];
  const visit = (lines, block) => {
    for (const line of lines) {
      const here = ['object', 'behaviour', 'task'].includes(line.keyword) ? `${line.keyword} ${nameOf(line)}` : block;
      const match = line.keyword === 'decision' ? OPEN.exec(line.text) : null;
      if (match) {
        out.push({
          line: line.number,
          block,
          text: line.text,
          role: match.groups.role.trim(),
          date: match.groups.date,
          question: match.groups.question.trim(),
          answer: answerOf(line),
          hasAnswerLine: line.children.some((child) => child.keyword === 'answer'),
        });
      }
      visit(line.children, here);
    }
  };
  visit(tree(source), null);
  return out;
}

/** openQuestions returns every open decision of a module, in file order. */
export function openQuestions(module) {
  return listIFiles(module.objectsDir).flatMap((file) => {
    const source = fs.readFileSync(path.join(module.objectsDir, file), 'utf8');
    return questionsIn(source).map((q) => ({ ...q, file: `objects/${file}`, object: path.posix.basename(file, '.i') }));
  });
}

/** answersIn reads `i/open.i` and returns each question that has an `answer` line there. */
export function answersIn(source) {
  return tree(source)
    .filter((line) => line.keyword === 'decision' && isOpen(line.text) && answerOf(line))
    .map((line) => {
      const where = line.children.map((child) => WHERE.exec(child.text)).find(Boolean);
      return where ? { text: line.text, answer: answerOf(line), file: where.groups.file, line: Number(where.groups.line) } : null;
    })
    .filter(Boolean);
}

/** placeAnswer writes one answer under its question in the object's file, and tells whether it found the question. */
function placeAnswer(module, pending) {
  const file = path.join(module.iDir, pending.file);
  if (!fs.existsSync(file)) {
    return false;
  }
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const sameQuestion = (index) => DECISION.exec(lines[index] ?? '')?.[2] === pending.text;
  const at = sameQuestion(pending.line - 1) ? pending.line - 1 : lines.findIndex((_, index) => sameQuestion(index));
  if (at < 0) {
    return false;
  }
  const indent = DECISION.exec(lines[at])[1];
  const answerLine = `${indent}  answer: ${pending.answer}`;
  for (let end = at + 1; end < lines.length && lines[end].trim() && lines[end].length - lines[end].trimStart().length > indent.length; end += 1) {
    if (/^answer:?(\s|$)/.test(lines[end].trimStart())) {
      lines[end] = answerLine;
      fs.writeFileSync(file, lines.join('\n'));
      return true;
    }
  }
  lines.splice(at + 1, 0, answerLine);
  fs.writeFileSync(file, lines.join('\n'));
  return true;
}

function readOpenFile(module) {
  const file = path.join(module.iDir, 'open.i');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}

/** applyAnswers moves the answers typed in `i/open.i` under their questions, and returns the ones whose question it could not find. */
export function applyAnswers(module) {
  return answersIn(readOpenFile(module)).filter((pending) => !placeAnswer(module, pending));
}

const sameQuestion = (a, b) => a.file === b.file && a.text === b.text;

/** renderOpen writes `i/open.i`: each question, its answer when one is written, and a note with where it sits. */
export function renderOpen(questions, pending = []) {
  const out = [];
  for (const lost of pending.filter((p) => !questions.some((q) => sameQuestion(q, p)))) {
    out.push(`decision ${lost.text}`, `  answer: ${lost.answer}`, `  note this question is no longer at ${lost.file}:${lost.line}; move the answer under it by hand`, '');
  }
  const waiting = questions.filter((q) => !q.answer && !pending.some((p) => sameQuestion(q, p)));
  out.push(waiting.length
    ? `note ${waiting.length === 1 ? 'one question waits' : `${waiting.length} questions wait`} for an answer`
    : 'note no question waits for an answer');
  if (questions.length) {
    out.push('note to answer a question, write your answer after answer: under it, then compile');
  }
  out.push('');
  for (const q of questions) {
    const typed = pending.find((p) => sameQuestion(q, p))?.answer;
    const block = q.block && !q.block.startsWith('object ') ? `, ${q.block}` : '';
    out.push(`decision ${q.text}`);
    if (typed || !q.answer) {
      // An answer line here holds only what was typed here; an empty one waits for the person.
      out.push(typed ? `  answer: ${typed}` : '  answer:');
    } else {
      // An answer written in the object's file stays there, so this list never holds a copy of it.
      out.push(`  note answered in its file: ${q.answer}; the next compile applies it`);
    }
    out.push(`  note ${q.object}${block}, ${q.file}:${q.line}`, '');
  }
  return out.join('\n');
}

/**
 * addAnswerSlots puts an empty `answer` line under each open question of the object files
 * that has none, so the person sees where the answer goes. It returns the files it changed.
 */
export function addAnswerSlots(module) {
  const changed = [];
  for (const file of listIFiles(module.objectsDir)) {
    const full = path.join(module.objectsDir, file);
    const source = fs.readFileSync(full, 'utf8');
    const lines = source.split('\n');
    for (const q of questionsIn(source).filter((question) => !question.hasAnswerLine).reverse()) {
      lines.splice(q.line, 0, `${DECISION.exec(lines[q.line - 1])[1]}  answer:`);
    }
    const text = lines.join('\n');
    if (text !== source) {
      fs.writeFileSync(full, text);
      changed.push(`objects/${file}`);
    }
  }
  return changed;
}

/**
 * writeOpen rewrites `i/open.i` from the questions still open, and keeps the answers typed
 * in it. With `apply`, as at compile, it first moves those answers under their questions.
 * With `slots`, it also puts an empty `answer` line under each open question of the object
 * files. It returns the questions, the answers it could not place, and how many questions wait.
 */
export function writeOpen(module, { apply = false, slots = false } = {}) {
  const missed = apply ? applyAnswers(module) : [];
  if (slots) {
    addAnswerSlots(module);
  }
  const pending = apply ? missed : answersIn(readOpenFile(module));
  const questions = openQuestions(module);
  const file = path.join(module.iDir, 'open.i');
  const text = renderOpen(questions, pending);
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) {
    fs.writeFileSync(file, text);
  }
  const waiting = questions.filter((q) => !q.answer && !pending.some((p) => sameQuestion(q, p))).length;
  return { questions, missed, waiting };
}
