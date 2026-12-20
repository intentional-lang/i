// Open questions are `decision` lines marked `open`, each with an `answer:` line
// under it for the person to fill. In i/open.i, where the compiler gathers them,
// each question gets a button that goes to its own line in one click.

const path = require('node:path');

const OPEN = /^(\s*)decision\s+(\d{4}-\d{2}-\d{2})\s+([^:]+):\s*open\b[,:]?\s*(.*)$/;
const WHERE = /(objects\/\S+\.i):(\d+)/;

/** openAt reads the open question on one line of text, or returns null. */
function openAt(text) {
  const match = OPEN.exec(text);
  return match ? { indent: match[1], role: match[3].trim(), question: match[4].trim() } : null;
}

/** whereOf reads the `file:line` note under a question of i/open.i. */
function whereOf(document, line) {
  const next = line + 1 < document.lineCount ? document.lineAt(line + 1).text : '';
  const match = WHERE.exec(next);
  return match ? { file: match[1], line: Number(match[2]) } : null;
}

function register(vscode) {
  const lenses = {
    provideCodeLenses(document) {
      const out = [];
      for (let line = 0; line < document.lineCount; line += 1) {
        const open = openAt(document.lineAt(line).text);
        if (!open) {
          continue;
        }
        const range = new vscode.Range(line, 0, line, 0);
        const where = path.basename(document.uri.fsPath) === 'open.i' ? whereOf(document, line) : null;
        if (where) {
          out.push(new vscode.CodeLens(range, { title: '$(go-to-file) Go to its line', command: 'i.goToQuestion', arguments: [document.uri, where] }));
        }
      }
      return out;
    },
  };

  const links = {
    provideDocumentLinks(document) {
      const iDir = iDirOf(document.uri.fsPath);
      const out = [];
      for (let line = 0; line < document.lineCount; line += 1) {
        const text = document.lineAt(line).text;
        const match = WHERE.exec(text);
        if (match && iDir) {
          const target = vscode.Uri.file(path.join(iDir, match[1])).with({ fragment: `L${match[2]}` });
          out.push(new vscode.DocumentLink(new vscode.Range(line, match.index, line, match.index + match[0].length), target));
        }
      }
      return out;
    },
  };

  async function goTo(fromUri, where) {
    const iDir = iDirOf(fromUri.fsPath);
    const document = await vscode.workspace.openTextDocument(path.join(iDir, where.file));
    const position = new vscode.Position(Math.max(0, where.line - 1), 0);
    await vscode.window.showTextDocument(document, { selection: new vscode.Range(position, position) });
  }

  return [
    vscode.languages.registerCodeLensProvider('i', lenses),
    vscode.languages.registerDocumentLinkProvider('i', links),
    vscode.commands.registerCommand('i.goToQuestion', goTo),
  ];
}

/** iDirOf finds the `i` folder that holds a file. */
function iDirOf(file) {
  let dir = path.dirname(file);
  while (dir !== path.dirname(dir)) {
    if (path.basename(dir) === 'i') {
      return dir;
    }
    dir = path.dirname(dir);
  }
  return null;
}

module.exports = { register, openAt };
