/**
 * Safe arithmetic evaluator.
 *
 * Never use `eval()` or `new Function()` on text that came from a chat —
 * that would let anyone who can message the bot run arbitrary code on your
 * machine. Instead this is a small recursive-descent parser: it only
 * understands numbers, parentheses and + - * / % ^, so nothing else can
 * possibly run.
 *
 *   calc('2 + 3 * (4 - 1)')  -> 11
 *   calc('2^10')             -> 1024
 */
export function calc(input) {
  const src = String(input).replace(/\s+/g, '');
  if (!src) throw new Error('empty expression');
  let i = 0;

  const peek = () => src[i];
  const eat = (ch) => (src[i] === ch ? (i++, true) : false);

  function parseExpr() {
    let value = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = src[i++];
      const rhs = parseTerm();
      value = op === '+' ? value + rhs : value - rhs;
    }
    return value;
  }

  function parseTerm() {
    let value = parseFactor();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = src[i++];
      const rhs = parseFactor();
      if (op === '*') value *= rhs;
      else if (op === '/') value /= rhs;
      else value %= rhs;
    }
    return value;
  }

  function parseFactor() {
    const base = parseUnary();
    if (eat('^')) return Math.pow(base, parseFactor()); // right-associative
    return base;
  }

  function parseUnary() {
    if (eat('-')) return -parseUnary();
    if (eat('+')) return parseUnary();
    return parseAtom();
  }

  function parseAtom() {
    if (eat('(')) {
      const value = parseExpr();
      if (!eat(')')) throw new Error('missing closing parenthesis');
      return value;
    }
    const start = i;
    while (i < src.length && /[0-9.]/.test(src[i])) i++;
    if (start === i) throw new Error(`unexpected character '${src[i] ?? ''}'`);
    const n = Number(src.slice(start, i));
    if (Number.isNaN(n)) throw new Error('not a number');
    return n;
  }

  const result = parseExpr();
  if (i < src.length) throw new Error(`unexpected input '${src.slice(i)}'`);
  if (!Number.isFinite(result)) throw new Error('result is not a finite number');
  return result;
}
