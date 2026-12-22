// Model choices are data, never SQL fragments, TypeScript names or expressions.
const fields = ['requestId', 'customerId', 'eventId'] as const;
const maxRules = 4;
const maxLength = 4096;
type Field = typeof fields[number];
type Predicate = { column: Field; op: 'eq' | 'ne'; bind: Field };
type Rule = { where: Predicate[]; action: 'replay' | 'conflict' };
type Proposal = { rules: Rule[]; otherwise: 'continue' | 'conflict' };

// The Ollama agent route cannot use --output-schema. Supply a compact JSON
// Schema as prompt data; the local validator below is always authoritative.
function closed(properties: Record<string, unknown>) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}

const conditionSchema = closed({ column: { enum: fields }, op: { enum: ['eq', 'ne'] }, bind: { enum: fields } });
const ruleSchema = closed({
  where: { type: 'array', minItems: 1, maxItems: fields.length, items: conditionSchema },
  action: { enum: ['replay', 'conflict'] },
});
export const proposalSchema = closed({
  rules: { type: 'array', minItems: 1, maxItems: maxRules, items: ruleSchema },
  otherwise: { enum: ['continue', 'conflict'] },
});

export const schemaInstructions = `Return ONE raw JSON object matching this schema. Do not return the schema itself.
JSON Schema: ${JSON.stringify(proposalSchema)}
Rules run in order; first matching lookup wins. AND all where conditions on one bookings row. Compare stored column to incoming parameter bind using eq (=) or ne (<>). No repeated column within a rule or repeated lookup.
Action replay returns the row (HTTP 201); conflict returns undefined (HTTP 409, no booking). Only if no rule matches, otherwise selects continue (original transaction body) or conflict.
Unrelated syntax example for a library shelf lookup (fictional fields, NOT valid booking names):
{"rules":[{"where":[{"column":"shelfId","op":"eq","bind":"shelfId"}],"action":"replay"}],"otherwise":"continue"}
Choose the booking predicates, bindings, rule order, actions and fallback yourself. Start with { and end with }. No Markdown, prose, code, escapes or duplicate keys. Max ${maxLength} characters.`;

function exactKeys(value: unknown, ...keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function field(value: unknown): value is Field {
  return fields.some(name => name === value);
}

function validate(value: unknown): { proposal: Proposal } | { problem: string } {
  if (!exactKeys(value, 'rules', 'otherwise') || !Array.isArray(value.rules) ||
      !value.rules.length || value.rules.length > maxRules) {
    return { problem: `SCHEMA: Provide only rules (1-${maxRules} objects) and otherwise.` };
  }
  if (value.otherwise !== 'continue' && value.otherwise !== 'conflict') {
    return { problem: 'FALLBACK: otherwise must be continue or conflict.' };
  }
  const rules: Rule[] = [];
  const lookups = new Set<string>();
  for (const [index, rule] of value.rules.entries()) {
    const at = `rules[${index}]`;
    if (!exactKeys(rule, 'where', 'action') || !Array.isArray(rule.where) ||
        !rule.where.length || rule.where.length > fields.length) {
      return { problem: `RULE at ${at}: Provide only where (1-3 conditions) and action.` };
    }
    if (rule.action !== 'replay' && rule.action !== 'conflict') {
      return { problem: `ACTION at ${at}: Use replay or conflict.` };
    }
    const where: Predicate[] = [];
    for (const [i, term] of rule.where.entries()) {
      const location = `${at}.where[${i}]`;
      if (!exactKeys(term, 'column', 'op', 'bind') || !field(term.column) || where.some(p => p.column === term.column)) {
        return { problem: `CONDITION at ${location}: Use only column, op, bind and a distinct allowed column.` };
      }
      if (term.op !== 'eq' && term.op !== 'ne') return { problem: `OP at ${location}: Use eq or ne.` };
      if (!field(term.bind)) return { problem: `BIND at ${location}: Use a parameter name: ${fields.join(', ')}.` };
      where.push({ column: term.column, op: term.op, bind: term.bind });
    }
    // AND is commutative. Keep each binding with its predicate and never reorder decisions.
    where.sort((a, b) => fields.indexOf(a.column) - fields.indexOf(b.column));
    const key = JSON.stringify(where);
    if (lookups.has(key)) return { problem: `DUPLICATE at ${at}: Do not repeat a lookup.` };
    lookups.add(key);
    rules.push({ where, action: rule.action });
  }
  return { proposal: { rules, otherwise: value.otherwise } };
}

function render({ rules, otherwise }: Proposal) {
  const lines: string[] = [];
  for (const [index, { where, action }] of rules.entries()) {
    const local = `match${index + 1}`;
    const predicate = where.map(p => `${p.column} ${p.op === 'eq' ? '=' : '<>'} ?`).join(' AND ');
    const args = where.map(p => p.bind).join(', ');
    lines.push(`const ${local} = db.prepare('SELECT * FROM bookings WHERE ${predicate}').get(${args});`,
      `if (${local}) return ${action === 'replay' ? local : 'undefined'};`);
  }
  if (otherwise === 'conflict') lines.push('return undefined;');
  return lines.join('\n');
}

export function structuredGuard(text: string) {
  if (text.length > maxLength) return { problem: `LENGTH: Limit JSON to ${maxLength} characters.` };
  let value: unknown;
  try { value = JSON.parse(text); }
  catch { return { problem: 'FORMAT: Return one valid JSON object without fences, comments or surrounding prose.', malformed: true }; }
  const result = validate(value);
  if ('problem' in result) return result;
  // All allowed keys and values are simple tokens. Round-trip the original key order
  // to detect repeated keys silently collapsed by JSON.parse, including escaped aliases.
  if (JSON.stringify(value) !== text.replace(/[ \r\n\t]/g, '')) {
    return { problem: 'FORMAT: Remove duplicate keys and JSON escapes.' };
  }
  return { guard: render(result.proposal) };
}
