import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';
import { plan, scenarios } from '../verification/contract.ts';
import { correctiveRounds, instructions, type Round } from '../phase3/corrections.ts';
import { guardProblem, insertion, parseProposal, reviewedInsertion, validateGuard } from '../phase3/proposal.ts';
import { digest } from '../phase3/files.ts';
import { falseFix } from './fixtures/false-fix.ts';

// Handwritten validator inputs only. The intentionally wrong fixture passes the
// syntax policy, not the booking contract. No model or Tirion process runs here.
test('model responses cannot bypass the schema with otherwise valid TypeScript', () => {
  expect(validateGuard(falseFix)).toBe(true);
  expect(parseProposal(falseFix).problem).toMatch(/^FORMAT:/);
  for (const wrapper of ['', 'ts', 'typescript']) {
    expect(parseProposal(`\n\`\`\`${wrapper}\r\n${falseFix}\n\`\`\`\n`).problem).toMatch(/^FORMAT:/);
  }
  expect(parseProposal(`Explanation\n\`\`\`ts\n${falseFix}\n\`\`\``).problem).toMatch(/^FORMAT:/);
  expect(parseProposal('```ts\n{}\n```\n```ts\n{}\n```').problem).toMatch(/^FORMAT:/);
});

const declaration = falseFix.split('\n')[0]!;
const invalid = [
  ['EMPTY', '  '], ['LENGTH', 'a'.repeat(2001)], ['CHARACTER', 'const π = 2;'],
  ['SLASH', '// comment'], ['SLASH', 'const x = "\\n";'], ['SYNTAX', 'const x = ;'],
  ['CONST_ONLY', declaration.replace('const', 'let')],
  ['LOCAL_DECLARATION', declaration.replace('previous', '{ previous }')],
  ['LOCAL_DECLARATION', declaration.replace('previous', 'previous: unknown')],
  ['GET_CALL', declaration.replace('.get(', '.all(')], ['GET_CALL', declaration.replace(';', ' as any;')],
  ['GET_CALL', declaration.replace('.get(', '?.get(')], ['GET_CALL', declaration.replace('.get(', '.get<string>(')],
  ['PREPARE_CALL', declaration.replace('db.prepare', 'other.prepare')],
  ['PREPARE_CALL', declaration.replace(').get', ', true).get')],
  ['SQL_LITERAL', 'const x = db.prepare(sql).get();'],
  ['SQL_LITERAL', 'const x = db.prepare(`SELECT ${field} FROM bookings`).get();'],
  ['SQL_SCOPE', declaration.replace('bookings', 'payments')],
  ['SQL_SCOPE', declaration.replace('SELECT * FROM', 'DELETE FROM')],
  ['SQL_SEMICOLON', declaration.replace('?', '?;')],
  ['BIND_ARGUMENT', declaration.replace('.get(customerId)', '.get(body.customerId)')],
  ['BIND_ARGUMENT', declaration.replace('.get(customerId)', '.get([customerId])')],
  ['IF_CONDITION', `${declaration}\nif (previous !== undefined) return previous;`],
  ['IF_CONDITION', `{ ${declaration} }\nif (previous) return previous;`],
  ['NO_ELSE', `${falseFix} else return undefined;`],
  ['RETURN_VALUE', `${declaration}\nreturn previous.id;`], ['RETURN_VALUE', 'return requestId;'],
  ['STATEMENT', 'function book() {}'], ['STATEMENT', 'process.exit(1);'],
] as const;

test.for(invalid)('rejects %s with the same rule before any insertion', ([rule, fragment]) => {
  const problem = guardProblem(fragment);
  expect(problem?.split(/[ :]/)[0]).toBe(rule);
  expect(validateGuard(fragment)).toBe(false);
  expect(parseProposal(fragment).problem).toBeDefined();
  expect(() => insertion(fragment)).toThrow(problem!);
});

test('only unmodified const declarations qualify, including inside nested blocks', () => {
  expect(validateGuard(`{ ${falseFix} }`)).toBe(true);
  for (const keyword of ['var', 'let', 'using', 'await using', 'export const', 'declare const']) {
    expect(guardProblem(declaration.replace('const', keyword))).toMatch(/^CONST_ONLY/);
  }
});

test('SQL scanner accepts bounded booking lookups and keeps bindings paired with placeholders', () => {
  for (const sql of ['SELECT * FROM bookings', 'select id, customerId FROM bookings LIMIT 1',
    'SELECT *FROM bookings', 'SELECT   id\nFROM\tbookings']) {
    expect(validateGuard(`const x = db.prepare(\`${sql}\`).get();`)).toBe(true);
  }
  for (const op of ['=', '<>', '!=', '<', '<=', '>', '>=', '==']) {
    const sql = `SELECT id,requestId FROM bookings WHERE requestId${op}? AND customerId = ? LIMIT 1`;
    expect(validateGuard(`const x = db.prepare('${sql}').get(requestId, customerId);`)).toBe(true);
    expect(guardProblem(`const x = db.prepare('${sql}').get(requestId);`)).toMatch(/^SQL_SCOPE/);
  }
});

test('SQL scanner rejects ambiguous projections, malformed predicates and scope escapes', () => {
  for (const sql of ['SELECT id, FROM bookings', 'SELECT FROM bookings', 'SELECT * FROM bookingsX',
    'SELECT id FROM payments UNION SELECT id FROM bookings', 'SELECT * FROM bookings JOIN payments',
    'SELECT * FROM bookings, payments', 'SELECT * FROM bookings UNION SELECT id FROM payments',
    'SELECT * FROM bookings WHERE requestId = ? OR 1=1', 'SELECT * FROM bookings WHERE id = ? AND',
    'SELECT * FROM bookings WHERE requestId = ?1', 'SELECT random() FROM bookings', 'SELECT b.id FROM bookings',
    'SELECT * FROM bookings -- comment', 'SELECT "id" FROM bookings', `SELECT ${' '.repeat(1800)}not_a_lookup`,
    `SELECT ${'id, '.repeat(430)}FROM payments`]) {
    const args = sql.includes('?') ? 'requestId' : '';
    expect(guardProblem(`const x = db.prepare(\`${sql}\`).get(${args});`)).toMatch(/^SQL_SCOPE/);
  }
});

test('locations identify the forbidden node without exposing rejected source', () => {
  const fragment = `${declaration}\r\nif (previous) {\r\n  return sensitiveIdentifier;\r\n}`;
  const problem = guardProblem(fragment)!;
  expect(problem).toMatch(/^RETURN_VALUE at 3:3:/);
  expect(problem).not.toContain('sensitiveIdentifier');
  expect(guardProblem('const x = ;')).toMatch(/^SYNTAX TS\d+ at 1:\d+:/);
});

// Deliberately nonsensical comparisons: neither the validator nor the renderer
// should silently replace the model's parameter choices with a booking solution.
const condition = { column: 'customerId', op: 'ne', bind: 'eventId' };
const other = { column: 'requestId', op: 'eq', bind: 'customerId' };
const rule = { where: [condition, other], action: 'conflict' };
const another = { where: [other], action: 'replay' };
const input = { rules: [rule, another], otherwise: 'continue' };
const answer = JSON.stringify(input);
const first = `const match1 = db.prepare('SELECT * FROM bookings WHERE requestId = ? AND customerId <> ?').get(customerId, eventId);
if (match1) return undefined;`;
const second = `const match2 = db.prepare('SELECT * FROM bookings WHERE requestId = ?').get(customerId);
if (match2) return match2;`;

test('ordered decisions, paired bindings, actions and fall-through come only from the JSON', () => {
  const guard = `${first}\n${second}`;
  expect(parseProposal(answer)).toEqual({ guard });
  expect(guardProblem(guard)).toBeUndefined();
  expect(insertion(guard).source).toMatch(/if \(match2\) return match2;\r?\n    const event = db.prepare/);
  expect(parseProposal(JSON.stringify({ ...input, otherwise: 'conflict' })).guard).toBe(`${guard}\nreturn undefined;`);
  const reversed = JSON.stringify({ ...input, rules: [another, rule] });
  expect(parseProposal(reversed).guard).toBe(`${second.replaceAll('match2', 'match1')}\n${first.replaceAll('match1', 'match2')}`);
});

test('duplicate digests include reformatted objects and permuted AND terms, not changed decisions', () => {
  const prior = insertion(`${first}\n${second}`).patchDigest;
  const equivalent = { otherwise: 'continue', rules: [{ action: 'conflict', where: [other, condition] }, another] };
  for (const text of [answer, `\n${answer}\n`, JSON.stringify(equivalent, null, 2)]) {
    expect(parseProposal(text, ['unrelated', prior])).toEqual({ problem: 'duplicate proposal' });
  }
  expect(parseProposal(answer, ['unrelated']).guard).toBeDefined();
  expect(parseProposal(JSON.stringify({ ...input, rules: [another, rule] }), [prior]).guard).toBeDefined();
});

test('receipt checks bind validated JSON to its response digest, guard and patch', () => {
  const guard = `${first}\n${second}`;
  const patch = insertion(guard);
  const saved = { guard, patchDigest: patch.patchDigest, proposalJson: answer, responseDigest: digest(answer) };
  expect(reviewedInsertion(saved)).toEqual(patch);
  const changed = JSON.stringify({ ...input, rules: [another] });
  expect(() => reviewedInsertion({ ...saved, proposalJson: changed })).toThrow('Invalid prior proposal');
  expect(() => reviewedInsertion({ ...saved, proposalJson: changed, responseDigest: digest(changed) })).toThrow('Invalid prior proposal');
  expect(() => reviewedInsertion({ ...saved, patchDigest: 'changed' })).toThrow('Invalid prior proposal');
});

const withTerm = (term: unknown) => ({ ...input, rules: [{ ...rule, where: [term] }] });
const malformed = [
  ['FORMAT', ''], ['FORMAT', '{'], ['FORMAT', `${answer}${answer}`], ['FORMAT', `\`\`\`json\n${answer}\n\`\`\``],
  ['FORMAT', answer.replace('"op":"ne"', '"op":"secret","op":"ne"')],
  ['FORMAT', answer.replace('"bind":', '"b\\u0069nd":"secret","bind":')],
  ['LENGTH', 'a'.repeat(4097)], ['SCHEMA', null], ['SCHEMA', []], ['SCHEMA', { rules: [rule] }],
  ['SCHEMA', { ...input, path: 'secret' }], ['SCHEMA', { ...input, rules: [] }],
  ['SCHEMA', { ...input, rules: Array(5).fill(rule) }], ['FALLBACK', { ...input, otherwise: 'replay' }],
  ['RULE', { ...input, rules: [null] }], ['RULE', { ...input, rules: [{ ...rule, sql: 'secret' }] }],
  ['RULE', { ...input, rules: [{ ...rule, where: [] }] }], ['ACTION', { ...input, rules: [{ ...rule, action: 'delete' }] }],
  ['CONDITION', withTerm(null)], ['CONDITION', withTerm({ ...other, column: 'id OR secret' })],
  ['CONDITION', withTerm({ ...other, expression: 'secret' })], ['CONDITION', withTerm({ column: 'requestId', op: 'eq' })],
  ['CONDITION', { ...input, rules: [{ ...rule, where: [other, other] }] }],
  ['DUPLICATE', { ...input, rules: [rule, { ...rule, action: 'replay', where: [other, condition] }] }],
  ['OP', withTerm({ ...other, op: 'OR' })], ['OP', withTerm({ ...other, op: { eq: 'secret' } })],
  ...['secret', 'body.customerId', 'requestId || secret', 'constructor', ['eventId'], 0, null, { field: 'eventId' }]
    .map(bind => ['BIND', withTerm({ ...other, bind })] as const),
] as const;

test.for(malformed)('rejects %s without a guard or echoing untrusted data', ([code, value]) => {
  const result = parseProposal(typeof value === 'string' ? value : JSON.stringify(value));
  expect(result.problem?.split(/[ :]/)[0]).toBe(code);
  expect(result.problem).not.toContain('secret');
  expect(result.guard).toBeUndefined();
});

test('the restricted grammar supports multiple lookups, compound SQL predicates and a conflict return', () => {
  // Syntax witness only: projected IDs and unconditional rejection cannot implement a repair.
  const fragment = `const probe = db.prepare('SELECT id FROM bookings WHERE eventId = ? AND requestId = ? AND customerId = ?').get(eventId, requestId, customerId);
  const other = db.prepare('SELECT id FROM bookings WHERE customerId <> ?').get(customerId);
  if (probe) return undefined;
  if (other) return undefined;`;
  expect(guardProblem(fragment)).toBeUndefined();
  expect(validateGuard(fragment.replace('if (probe)', 'if (probe.id)'))).toBe(false);
  expect(validateGuard(falseFix)).toBe(true); // A separate, deliberately wrong fixture exercises returning a row.
});

test('permitted predicates distinguish replay, conflict and fresh input across all eight plans', () => {
  // Read-only predicate probes on a minimal table, never a booking implementation or patch.
  const db = new DatabaseSync(':memory:');
  const predicates = ['requestId = ?', 'requestId = ? AND customerId = ? AND eventId = ?'];
  try {
    db.exec('CREATE TABLE bookings (requestId TEXT, customerId TEXT, eventId TEXT)');
    const probes = predicates.map((where, i) => {
      const sql = `SELECT requestId FROM bookings WHERE ${where}`;
      const args = i === 0 ? 'requestId' : 'requestId, customerId, eventId';
      expect(validateGuard(`const probe = db.prepare('${sql}').get(${args});`)).toBe(true);
      return db.prepare(sql);
    });
    for (const id of scenarios) {
      const { first, second } = plan(id, 42);
      const matches = (request: typeof first) => probes.map((probe, i) => Boolean(probe.get(
        ...[request.requestId, request.customerId, request.eventId].slice(0, i === 0 ? 1 : 3))));
      db.exec('DELETE FROM bookings');
      expect(matches(first)).toEqual([false, false]); // Existing purchase path remains reachable.
      db.prepare('INSERT INTO bookings VALUES (?,?,?)').run(first.requestId, first.customerId, first.eventId);
      if (['SC-002', 'SC-003', 'SC-007'].includes(id)) expect(matches(first)).toEqual([true, true]);
      if (id === 'SC-004' || id === 'SC-005') expect(matches(second)).toEqual([false, false]);
      if (id === 'SC-008') expect(matches(second)).toEqual([true, false]);
    }
  } finally { db.close(); }
});

test('corrective feedback is cumulative and stops at three total validations', () => {
  const rounds: Round[] = [];
  const fragments = ['let x = 1;', answer.replace('eventId', 'forbiddenName'), answer.replace('"ne"', '"gt"')];
  const result = correctiveRounds(round => {
    rounds.push(round);
    const diagnostic = parseProposal(fragments[round.number - 1]!).problem!;
    return { status: 'invalid', diagnostic: [diagnostic] };
  });
  expect(rounds.map(r => r.number)).toEqual([1, 2, 3]);
  expect(rounds[0]?.feedback).toEqual([]);
  expect(instructions(rounds[1]!)).toContain('Attempt 1: FORMAT');
  const last = instructions(rounds[2]!);
  expect(last).toContain('Attempt 1: FORMAT');
  expect(last).toContain('Attempt 2: BIND at rules[0].where[0]');
  expect(last).not.toContain('forbiddenName');
  expect(last).toContain('ONE raw JSON object');
  expect(last).not.toContain('raw TypeScript');
  const example = last.split('\n').find(line => line.startsWith('{'))!;
  expect(example).toContain('shelfId');
  expect(parseProposal(example).problem).toMatch(/^CONDITION/);
  expect(result.diagnostic[0]).toMatch(/^OP/);
  expect(() => instructions({ number: 4, feedback: [] })).toThrow('Invalid repair round');
});

test.for(['unavailable', 'unsafe', 'uncertain', 'proposed'])('retry policy stops on %s', status => {
  const rounds: number[] = [];
  correctiveRounds(round => {
    rounds.push(round.number);
    return { status, diagnostic: [] };
  });
  expect(rounds).toEqual([1]);
});
