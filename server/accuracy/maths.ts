/** Bounded exact rational arithmetic. Never eval JavaScript or model code. */
type Rational = { n: bigint; d: bigint };
function fraction(n: bigint, d = 1n): Rational {
  if (!d) throw new Error("Division by zero is not a valid classroom answer.");
  if (n.toString(2).length > 512 || d.toString(2).length > 512) throw new Error("Calculation exceeds the supported size.");
  const gcd = (a: bigint, b: bigint): bigint => b ? gcd(b, a % b) : a;
  const sign = d < 0n ? -1n : 1n;
  const g = gcd(n < 0n ? -n : n, d < 0n ? -d : d) || 1n;
  return { n: n / g * sign, d: d / g * sign };
}
export function calculate(expression: string) {
  if (typeof expression !== "string" || expression.length > 160 || !/^[\d\s.+*/()^−×÷-]+$/.test(expression)) throw new Error("Use a bounded arithmetic expression with numbers and + − × ÷ parentheses or powers.");
  const source = expression.replace(/−/g, "-").replace(/×/g, "*").replace(/÷/g, "/").replace(/\s/g, "");
  const tokens = source.match(/\d+(?:\.\d+)?|[()+*/^.-]/g) || [];
  if (tokens.join("") !== source || tokens.length > 80) throw new Error("Unsupported arithmetic expression.");
  let at = 0, depth = 0;
  const take = (t: string) => tokens[at] === t ? (++at, true) : false;
  function atom(): Rational {
    if (++depth > 12) throw new Error("Calculation is too deeply nested.");
    let result: Rational;
    if (take("(")) { result = sum(); if (!take(")")) throw new Error("Unclosed arithmetic parentheses."); }
    else {
      const t = tokens[at++];
      if (!t || !/^\d+(?:\.\d+)?$/.test(t) || t.length > 24) throw new Error("Invalid arithmetic number.");
      const [whole, decimal = ""] = t.split(".");
      result = fraction(BigInt(whole + decimal), 10n ** BigInt(decimal.length));
    }
    depth--; return result;
  }
  function power(): Rational {
    const a = atom();
    if (!take("^")) return a;
    const b = unary();
    if (b.d !== 1n || b.n < -12n || b.n > 12n || (!a.n && !b.n)) throw new Error("Use integer powers from -12 to 12; 0^0 is not supported.");
    const p = b.n < 0n ? -b.n : b.n;
    return b.n < 0n ? fraction(a.d ** p, a.n ** p) : fraction(a.n ** p, a.d ** p);
  }
  function unary(): Rational { if (take("+")) return unary(); if (take("-")) { const a = unary(); return fraction(-a.n, a.d); } return power(); }
  function product(): Rational {
    let a = unary();
    while (tokens[at] === "*" || tokens[at] === "/") {
      const op = tokens[at++], b = unary();
      a = op === "*" ? fraction(a.n * b.n, a.d * b.d) : fraction(a.n * b.d, a.d * b.n);
    }
    return a;
  }
  function sum(): Rational {
    let a = product();
    while (tokens[at] === "+" || tokens[at] === "-") {
      const op = tokens[at++], b = product();
      a = fraction(a.n * b.d + (op === "+" ? b.n : -b.n) * a.d, a.d * b.d);
    }
    return a;
  }
  const result = sum();
  if (at !== tokens.length) throw new Error("Unsupported arithmetic syntax.");
  return { expression, numerator: result.n.toString(), denominator: result.d.toString(), answer: result.d === 1n ? String(result.n) : `${result.n}/${result.d}` };
}
