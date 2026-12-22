import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { structuredGuard } from './structured.ts';
import { digest, exact, files, read, revision, sample, verified } from './files.ts';

// Only a transaction-local guard is editable. Never execute arbitrary model text,
// import a candidate into the orchestrator, or interpret a model-supplied path.
function issue(node: ts.Node, rule: string, message: string) {
  const { line, character } = node.getSourceFile().getLineAndCharacterOfPosition(node.getStart());
  return `${rule} at ${line + 1}:${character + 1}: ${message}`;
}

function queryProblem(node: ts.Expression): string | undefined {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) ||
      node.expression.name.text !== 'get' || node.typeArguments || node.questionDotToken || node.expression.questionDotToken) {
    return issue(node, 'GET_CALL', `Invalid ${ts.SyntaxKind[node.kind]} initializer. Use only direct .get(...); no casts, optional chains, generics or other calls.`);
  }
  const prepare = node.expression.expression;
  if (!ts.isCallExpression(prepare) || prepare.expression.getText() !== 'db.prepare' ||
      prepare.arguments.length !== 1 || prepare.typeArguments || prepare.questionDotToken) {
    return issue(prepare, 'PREPARE_CALL', 'Call db.prepare with one static SQL literal directly before .get(...).');
  }
  const sql = prepare.arguments[0]!;
  if (!ts.isStringLiteralLike(sql)) return issue(sql, 'SQL_LITERAL', 'Use a single literal, not variables, interpolation or concatenation.');
  if (sql.text.includes(';')) return issue(sql, 'SQL_SEMICOLON', 'Remove the semicolon inside the SQL literal; end the TypeScript statement outside it.');
  if (!/^SELECT\s+[\w*,\s]+\bFROM\s+bookings\b[\w\s?=<>!,]*$/i.test(sql.text)) {
    return issue(sql, 'SQL_SCOPE', 'Start with SELECT columns FROM bookings. No other table, SQL semicolon, quotes, dots, parentheses or functions. Use ? placeholders.');
  }
  for (const arg of node.arguments) {
    if (!ts.isIdentifier(arg) || !['customerId', 'eventId', 'requestId'].includes(arg.text)) {
      return issue(arg, 'BIND_ARGUMENT', 'Bind only bare requestId, customerId or eventId identifiers, not objects, arrays or property accesses.');
    }
  }
}

function declarationProblem(statement: ts.VariableStatement, locals: Set<string>) {
  if (statement.modifiers || !(statement.declarationList.flags & ts.NodeFlags.Const)) {
    return issue(statement, 'CONST_ONLY', 'Use const with no modifiers, not let, var or export.');
  }
  for (const decl of statement.declarationList.declarations) {
    if (!ts.isIdentifier(decl.name) || decl.type || !decl.initializer) {
      return issue(decl, 'LOCAL_DECLARATION', 'Declare a bare local name with an initializer, no destructuring or type annotation.');
    }
    const problem = queryProblem(decl.initializer);
    if (problem) return problem;
    locals.add(decl.name.text);
  }
}

function statementProblem(statement: ts.Statement, locals: Set<string>): string | undefined {
  if (ts.isVariableStatement(statement)) return declarationProblem(statement, locals);
  if (ts.isBlock(statement)) return blockProblem(statement.statements, new Set(locals));
  if (ts.isIfStatement(statement)) {
    if (!ts.isIdentifier(statement.expression) || !locals.has(statement.expression.text)) {
      return issue(statement.expression, 'IF_CONDITION', `Invalid ${ts.SyntaxKind[statement.expression.kind]} test. Use only if (local) with a previously declared local; no comparisons, negation, properties or compound tests.`);
    }
    if (statement.elseStatement) return issue(statement.elseStatement, 'NO_ELSE', 'Remove else; let the existing booking code continue.');
    return statementProblem(statement.thenStatement, locals);
  }
  if (!ts.isReturnStatement(statement)) {
    return issue(statement, 'STATEMENT', `Disallowed ${ts.SyntaxKind[statement.kind]}. Only const, if, blocks and return are permitted.`);
  }
  const value = statement.expression;
  if (!value || !ts.isIdentifier(value) || (!locals.has(value.text) && value.text !== 'undefined')) {
    return issue(statement, 'RETURN_VALUE', 'Return only a previously declared local or undefined, not a call, object, literal or field.');
  }
}

function blockProblem(statements: readonly ts.Statement[], locals: Set<string>) {
  for (const statement of statements) {
    const problem = statementProblem(statement, locals);
    if (problem) return problem;
  }
}

// Never copy a rejected identifier, literal or compiler message into evidence or the next prompt.
export function guardProblem(text: string): string | undefined {
  if (!text.trim()) return 'EMPTY: Provide the insertion statements, not an empty answer.';
  if (text.length > 2000) return 'LENGTH: Limit the insertion to 2000 characters.';
  const bad = /[^\x20-\x7e\r\n\t]|\/|\\/.exec(text);
  if (bad) {
    const lines = text.slice(0, bad.index).split(/\r\n?|\n/);
    const location = `${lines.length}:${lines.at(-1)!.length + 1}`;
    return bad[0] === '/' || bad[0] === '\\'
      ? `SLASH at ${location}: Remove comments, slashes and backslashes.`
      : `CHARACTER at ${location}: Use printable ASCII, tabs and newlines only.`;
  }
  try {
    const parsed = ts.transpileModule(text, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ESNext } });
    const diagnostic = parsed.diagnostics?.[0];
    if (diagnostic) {
      const pos = diagnostic.file?.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
      const where = pos ? ` at ${pos.line + 1}:${pos.character + 1}` : '';
      return `SYNTAX TS${diagnostic.code}${where}: Invalid TypeScript; check delimiters, quoting and statement boundaries.`;
    }
    const ast = ts.createSourceFile('guard.ts', text, ts.ScriptTarget.Latest, true);
    if (!ast.statements.length) return 'EMPTY: Expected TypeScript statements.';
    return blockProblem(ast.statements, new Set());
  } catch {
    return 'PARSER: Could not parse the guard safely. Simplify the statements.';
  }
}

export function validateGuard(text: string) {
  return guardProblem(text) === undefined;
}

export function parseProposal(answer: string, previous: readonly string[] = []) {
  const rendered = structuredGuard(answer);
  if ('problem' in rendered) return { problem: rendered.problem,
    category: 'malformed' in rendered ? 'MALFORMED_JSON' : 'SCHEMA_VALIDATION' };
  const { guard } = rendered;
  const problem = guardProblem(guard);
  if (problem) return { problem };
  if (previous.length && previous.includes(insertion(guard).patchDigest)) return { problem: 'duplicate proposal' };
  return { guard };
}

// Historical receipts have only a guard. New receipts must also reproduce it
// from the exact validated model answer, both on recovery and before feedback.
export function reviewedInsertion(attempt: { guard?: string; proposalJson?: string; responseDigest?: string; patchDigest?: string }) {
  if (!attempt.guard) throw new Error('Invalid prior proposal');
  if (attempt.proposalJson !== undefined && (digest(attempt.proposalJson) !== attempt.responseDigest ||
      parseProposal(attempt.proposalJson).guard !== attempt.guard)) throw new Error('Invalid prior proposal');
  const result = insertion(attempt.guard);
  if (result.patchDigest !== attempt.patchDigest) throw new Error('Invalid prior proposal');
  return result;
}

export function insertion(guard: string) {
  const problem = guardProblem(guard);
  if (problem) throw new Error(problem);
  const original = read(join(sample, 'store.ts'));
  const anchor = '    const event = db.prepare(`UPDATE inventory';
  const offset = original.indexOf(anchor);
  if (offset < 0 || original.lastIndexOf(anchor) !== offset) throw new Error('Unexpected source layout');
  const prefix = original.slice(0, offset);
  const line = prefix.split('\n').length;
  const lines = guard.trim().split(/\r?\n/).map(s => `    ${s}`);
  const newline = original.includes('\r\n') ? '\r\n' : '\n';
  const source = prefix + lines.join(newline) + newline + original.slice(offset);
  const patch = ['--- a/sample-app/store.ts', '+++ b/sample-app/store.ts',
    `@@ -${line - 1},2 +${line - 1},${lines.length + 2} @@`, ` ${prefix.split('\n').at(-2)}`,
    ...lines.map(s => `+${s}`), ` ${original.slice(offset).split('\n')[0]}`, ''].join('\n');
  return { source, patch, patchDigest: digest(patch) };
}

export function copySample(work: string) {
  mkdirSync(work);
  const target = join(work, 'sample-app');
  mkdirSync(target);
  for (const file of files) copyFileSync(join(sample, file), join(target, file));
  return target;
}

export function inspectCopy(work: string, expectedStore: string) {
  exact(work, ['sample-app']);
  const target = join(work, 'sample-app');
  const candidateRevision = revision(target);
  if (revision(sample) !== verified) throw new Error('Baseline changed');
  for (const file of files) {
    const expected = file === 'store.ts' ? expectedStore : read(join(sample, file));
    if (read(join(target, file)) !== expected) throw new Error('Unexpected modification');
  }
  return candidateRevision;
}

export function materialize(dir: string, guard: string) {
  const work = join(dir, 'work');
  const { source, patch, patchDigest } = insertion(guard);
  inspectCopy(work, read(join(sample, 'store.ts')));
  writeFileSync(join(work, 'sample-app', 'store.ts'), source);
  const candidateRevision = inspectCopy(work, source);
  writeFileSync(join(dir, 'proposal.patch'), patch, { flag: 'wx', mode: 0o600, flush: true });
  return { candidateRevision, patchDigest, changedFiles: ['sample-app/store.ts'] };
}
