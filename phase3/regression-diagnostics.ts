import { join } from 'node:path';
import type { JsonTestResults } from 'vitest/reporters';
import { read, regular, root } from './files.ts';

export type Failure = { file: string; test: string; reason: string; line?: number };

// Vitest includes absolute paths, stack traces, assertion values and possibly
// interpolated fixture data. Emit only known local titles and fixed categories.
function title(source: string, name: string, index: number) {
  for (const match of source.matchAll(/(?:^test\(|\)\()'([^'\r\n]{1,200})',/gm)) {
    const literal = match[1]!;
    if (literal === name) return literal;
    const parts = literal.split(/%[s#]/);
    if (parts.length === 2 && name.startsWith(parts[0]!) && name.endsWith(parts[1]!)) {
      return `${literal} [case ${index}]`;
    }
  }
  return `test #${index}`;
}

function category(message: string) {
  if (/\bUnexpected files\b/.test(message)) return 'Unexpected files in checked workspace';
  if (/timed out|timeout exceeded/i.test(message)) return 'Test or hook timed out';
  if (/AssertionError|\bexpected\b/i.test(message)) return 'Assertion failed';
  if (/ENOENT|cannot find module/i.test(message)) return 'Missing file or module';
  if (/EACCES|EPERM/.test(message)) return 'Access denied';
  if (/SQLITE_BUSY|database is locked/i.test(message)) return 'Database locked';
  if (/SyntaxError|TypeError|ReferenceError/.test(message)) return 'Test execution error';
  return 'Unclassified test or suite failure';
}

export function regressionFailures(report: Pick<JsonTestResults, 'testResults'>): Failure[] {
  const failures: Failure[] = [];
  for (const suite of report.testResults) {
    const file = /(?:^|\/)tests\/([\w-]{1,80}\.test\.ts)$/.exec(suite.name.replaceAll('\\', '/'))?.[1];
    const path = file && join(root, 'tests', file);
    const source = path && regular(path, true) ? read(path) : '';
    const safeFile = file && source ? file : 'unknown suite';
    const before = failures.length;
    for (const [index, test] of suite.assertionResults.entries()) {
      if (test.status !== 'failed') continue;
      const message = test.failureMessages?.[0] ?? '';
      const frame = message.replaceAll('\\', '/').split(`/tests/${safeFile}:`)[1];
      const line = Number(frame?.match(/^(\d{1,6}):/)?.[1]);
      failures.push({ file: safeFile, test: title(source, test.title, index + 1), reason: category(message),
        ...(line > 0 && { line }) });
      if (failures.length === 20) return failures;
    }
    if (suite.status === 'failed' && failures.length === before) {
      failures.push({ file: safeFile, test: 'suite setup or teardown', reason: category(suite.message) });
      if (failures.length === 20) return failures;
    }
  }
  return failures;
}
