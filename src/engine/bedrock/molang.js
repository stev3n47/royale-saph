// A safe subset of Molang, the expression language in Bedrock animation files: numbers, + - * /,
// unary minus, parentheses, query.anim_time / query.life_time and math.* functions. It is parsed into
// closures, never handed to eval or Function, so a model file can only ever compute a number.
// Molang is case-insensitive, and its trigonometry works in degrees.

const DEG = Math.PI / 180;

const FUNCTIONS = {
  'math.sin': (x) => Math.sin(x * DEG),
  'math.cos': (x) => Math.cos(x * DEG),
  'math.asin': (x) => Math.asin(x) / DEG,
  'math.acos': (x) => Math.acos(x) / DEG,
  'math.atan': (x) => Math.atan(x) / DEG,
  'math.atan2': (y, x) => Math.atan2(y, x) / DEG,
  'math.abs': Math.abs,
  'math.ceil': Math.ceil,
  'math.floor': Math.floor,
  'math.round': Math.round,
  'math.trunc': Math.trunc,
  'math.sqrt': Math.sqrt,
  'math.exp': Math.exp,
  'math.ln': Math.log,
  'math.pow': Math.pow,
  'math.min': Math.min,
  'math.max': Math.max,
  'math.mod': (a, b) => a % b,
  'math.clamp': (v, lo, hi) => Math.min(Math.max(v, lo), hi),
  'math.lerp': (a, b, t) => a + (b - a) * t,
};

const CONSTANTS = { 'math.pi': Math.PI };

/** What the expressions may read. */
const QUERIES = {
  'query.anim_time': (ctx) => ctx.animTime,
  'query.life_time': (ctx) => ctx.lifeTime,
};

function tokenize(src) {
  const tokens = [];
  const re = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)f?|([a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)*)|([-+*/(),]))/giy;
  let match;
  while (re.lastIndex < src.length) {
    const start = re.lastIndex;
    if (/^\s*$/.test(src.slice(start))) break;
    match = re.exec(src);
    if (!match) throw new Error(`Molang: unexpected "${src.slice(start, start + 12)}"`);
    if (match[1] !== undefined) tokens.push({ type: 'num', value: Number(match[1]) });
    else if (match[2] !== undefined) tokens.push({ type: 'id', value: match[2].toLowerCase().replace(/^q\./, 'query.') });
    else tokens.push({ type: 'op', value: match[3] });
  }
  return tokens;
}

/** Recursive descent over the tokens; returns a closure (ctx) => number. */
function parse(tokens) {
  let i = 0;
  const peek = () => tokens[i];
  const isOp = (value) => peek()?.type === 'op' && peek().value === value;
  const expect = (value) => {
    if (!isOp(value)) throw new Error(`Molang: expected "${value}"`);
    i++;
  };

  function primary() {
    const token = tokens[i++];
    if (!token) throw new Error('Molang: unexpected end');
    if (token.type === 'num') {
      const value = token.value;
      return () => value;
    }
    if (token.type === 'op' && token.value === '(') {
      const inner = additive();
      expect(')');
      return inner;
    }
    if (token.type === 'id') {
      const name = token.value;
      if (isOp('(')) {
        i++;
        const args = [];
        if (!isOp(')')) {
          args.push(additive());
          while (isOp(',')) {
            i++;
            args.push(additive());
          }
        }
        expect(')');
        if (!Object.hasOwn(FUNCTIONS, name)) throw new Error(`Molang: unknown function ${name}`);
        const fn = FUNCTIONS[name];
        return (ctx) => fn(...args.map((arg) => arg(ctx)));
      }
      // Own properties only: a name like "constructor" must not reach Object.prototype.
      if (Object.hasOwn(CONSTANTS, name)) {
        const value = CONSTANTS[name];
        return () => value;
      }
      if (Object.hasOwn(QUERIES, name)) return QUERIES[name];
      // Bedrock reads unknown queries and variables as 0.
      if (/^(query|variable|v|temp|t|context|c)\./.test(name)) return () => 0;
      throw new Error(`Molang: unknown name ${name}`);
    }
    throw new Error(`Molang: unexpected "${token.value}"`);
  }

  function unary() {
    if (isOp('-')) {
      i++;
      const inner = unary();
      return (ctx) => -inner(ctx);
    }
    if (isOp('+')) {
      i++;
      return unary();
    }
    return primary();
  }

  function multiplicative() {
    let left = unary();
    while (isOp('*') || isOp('/')) {
      const op = tokens[i++].value;
      const a = left;
      const b = unary();
      left = op === '*' ? (ctx) => a(ctx) * b(ctx) : (ctx) => a(ctx) / b(ctx);
    }
    return left;
  }

  function additive() {
    let left = multiplicative();
    while (isOp('+') || isOp('-')) {
      const op = tokens[i++].value;
      const a = left;
      const b = multiplicative();
      left = op === '+' ? (ctx) => a(ctx) + b(ctx) : (ctx) => a(ctx) - b(ctx);
    }
    return left;
  }

  const result = additive();
  if (i < tokens.length) throw new Error(`Molang: unexpected "${tokens[i].value}"`);
  return result;
}

/**
 * Compiles a Molang value: a number stays a number, a string becomes (ctx) => number, where
 * ctx is { animTime, lifeTime } in seconds. Throws on anything outside the subset.
 */
export function compileMolang(value) {
  if (typeof value === 'number') return value;
  const text = String(value).trim();
  if (/^-?(\d+\.?\d*|\.\d+)$/.test(text)) return Number(text);
  return parse(tokenize(text));
}

/** Evaluates a compiled value. */
export function evaluate(compiled, ctx) {
  return typeof compiled === 'number' ? compiled : compiled(ctx);
}
