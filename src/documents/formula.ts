/** Works out simple spreadsheet formulas, so previews that never calculate still show numbers. */
type Value = number | string | boolean | null;
type Rows = Value[][];
type Range = Value[][];

const letters = (name: string) => [...name.toUpperCase()].reduce((sum, c) => sum * 26 + c.charCodeAt(0) - 64, 0) - 1;
const tokens = /\s*(?:(\d+(?:\.\d+)?(?:e[+-]?\d+)?)|"((?:[^"]|"")*)"|((?:'(?:[^']|'')+'|[\p{L}_][\p{L}\p{N}_.]*)!)?(\$?[A-Z]{1,3}\$?\d{1,7})(?![\w(])(?::(\$?[A-Z]{1,3}\$?\d{1,7}))?|([A-Z][A-Z0-9.]*)(?=\s*\()|(TRUE|FALSE)\b|(<>|<=|>=|[-+*/^&=<>(),%]))/iuy;

class Unsupported extends Error {}
class DivisionByZero extends Error {}
/** What a spreadsheet shows for a division by zero. */
export const DIV = "#DIV/0!";

const number = (value: Value): number => {
  if (value === null || value === "") return 0;
  const out = Number(value);
  if (Number.isNaN(out)) throw new Unsupported();
  return out;
};
const single = (value: Value | Range): Value => {
  if (!Array.isArray(value)) return value;
  if (value.length !== 1 || value[0]!.length !== 1) throw new Unsupported();
  return value[0]![0] ?? null;
};
const flat = (args: (Value | Range)[]) => args.flatMap(arg => Array.isArray(arg) ? arg.flat() : [arg]);
const numbers = (args: (Value | Range)[]) => args.flatMap(arg => Array.isArray(arg) ? arg.flat().filter(v => typeof v === "number") : [number(arg)]);
const round = (value: number, digits: number) => {
  const shifted = Number(Math.abs(value) + "e" + digits);
  return Math.sign(value) * Number(Math.round(shifted) + "e" + -digits);
};
function matches(value: Value, rule: Value) {
  const [, op = "=", rest = ""] = /^(<>|<=|>=|=|<|>)?([\s\S]*)$/.exec(String(rule ?? ""))!;
  if (/[*?~]/.test(rest)) throw new Unsupported();
  const target = rest !== "" && !Number.isNaN(Number(rest)) ? Number(rest) : rest.toLowerCase();
  const found = typeof value === "string" ? value.toLowerCase() : value;
  if (op === "=") return found === target;
  if (op === "<>") return found !== target;
  if (typeof found !== "number" || typeof target !== "number") return false;
  return op === "<" ? found < target : op === ">" ? found > target : op === "<=" ? found <= target : found >= target;
}
function conditional(range: Value | Range | undefined, rule: Value | Range | undefined, values?: Value | Range) {
  if (!Array.isArray(range) || rule === undefined) throw new Unsupported();
  const keys = range.flat();
  const from = values === undefined ? keys : Array.isArray(values) ? values.flat() : [];
  if (from.length !== keys.length) throw new Unsupported();
  return from.filter((_, i) => matches(keys[i]!, single(rule)));
}

const functions: Record<string, (args: (Value | Range)[]) => Value> = {
  SUM: args => numbers(args).reduce((a, b) => a + b, 0),
  AVERAGE: args => { const list = numbers(args); if (!list.length) throw new Unsupported(); return list.reduce((a, b) => a + b, 0) / list.length; },
  MIN: args => numbers(args).reduce((a, b) => Math.min(a, b), Infinity),
  MAX: args => numbers(args).reduce((a, b) => Math.max(a, b), -Infinity),
  COUNT: args => numbers(args).length,
  COUNTA: args => flat(args).filter(v => v !== null && v !== "").length,
  ROUND: ([value, digits = 0]) => round(number(single(value!)), number(single(digits))),
  ABS: ([value]) => Math.abs(number(single(value!))),
  SUMIF: ([range, rule, values]) => conditional(range, rule, values).filter(v => typeof v === "number").reduce((a, b) => a + b, 0),
  COUNTIF: ([range, rule]) => conditional(range, rule).length,
  AND: args => flat(args).every(Boolean),
  OR: args => flat(args).some(Boolean),
};

/** Results by sheet and cell. A formula this cannot handle is left out, and the spreadsheet app fills it in. */
export function evaluate(sheets: { name: string; rows: Rows }[]) {
  const books = new Map(sheets.map(({ name, rows }) => [name.toLowerCase(), rows]));
  const done = new Map<string, Value>();
  const busy = new Set<string>();

  function cell(sheet: string, row: number, column: number): Value {
    const rows = books.get(sheet);
    if (!rows) throw new Unsupported();
    const value = rows[row]?.[column] ?? null;
    if (typeof value !== "string" || !/^=./.test(value)) return value;
    const key = sheet + "!" + row + "," + column;
    if (done.has(key)) return done.get(key)!;
    if (busy.has(key) || busy.size > 500) throw new Unsupported();
    busy.add(key);
    try {
      const result = calculate(value.slice(1), sheet);
      if (typeof result === "number" && !Number.isFinite(result)) throw new DivisionByZero();
      done.set(key, result);
      return result;
    } finally {
      busy.delete(key);
    }
  }

  function calculate(text: string, sheet: string): Value {
    const list: RegExpExecArray[] = [];
    tokens.lastIndex = 0;
    while (tokens.lastIndex < text.trimEnd().length) {
      const match = tokens.exec(text);
      if (!match) throw new Unsupported();
      list.push(match);
    }
    let at = 0;
    const operator = () => list[at]?.[8];
    const take = (...wanted: string[]) => wanted.includes(operator() ?? "") ? list[at++]![8]! : undefined;
    const expect = (wanted: string) => { if (!take(wanted)) throw new Unsupported(); };

    function atom(): Value | Range {
      const match = list[at++];
      if (!match) throw new Unsupported();
      const [, digits, quoted, book, from, to, name, truth, sign] = match;
      if (digits !== undefined) return Number(digits);
      if (quoted !== undefined) return quoted.replaceAll('""', '"');
      if (truth) return truth.toUpperCase() === "TRUE";
      if (from) {
        const place = (ref: string) => { const [, c, r] = /([A-Z]+)(\d+)/i.exec(ref.replaceAll("$", ""))!; return [Number(r) - 1, letters(c!)] as const; };
        const target = book ? book.slice(0, -1).replace(/^'|'$/g, "").replaceAll("''", "'").toLowerCase() : sheet;
        const [r1, c1] = place(from);
        if (!to) return cell(target, r1, c1);
        const [r2, c2] = place(to);
        if ((r2 - r1 + 1) * (c2 - c1 + 1) > 200_000) throw new Unsupported();
        const out: Range = [];
        for (let r = r1; r <= Math.min(r2, (books.get(target)?.length ?? 0) - 1); r++) out.push(Array.from({ length: c2 - c1 + 1 }, (_, n) => cell(target, r, c1 + n)));
        if (!books.has(target)) throw new Unsupported();
        return out;
      }
      if (name) {
        expect("(");
        const key = name.toUpperCase();
        if (key === "IF" || key === "IFERROR") return branch(key);
        const run = functions[key];
        if (!run) throw new Unsupported();
        const args: (Value | Range)[] = [];
        if (!take(")")) {
          do args.push(compare()); while (take(","));
          expect(")");
        }
        return run(args);
      }
      if (sign === "(") {
        const value = compare();
        expect(")");
        return value;
      }
      // A leading minus binds tighter than ^ in spreadsheets.
      if (sign === "-") return -number(single(atom()));
      if (sign === "+") return atom();
      throw new Unsupported();
    }
    /** Only the chosen side has to work out. */
    function branch(key: string): Value {
      const parts: [number, number][] = [];
      let depth = 0;
      for (let start = at; ; at++) {
        const sign = operator();
        if (at >= list.length) throw new Unsupported();
        if (sign === "(") depth++;
        else if (sign === ")" && depth) depth--;
        else if ((sign === "," || sign === ")") && !depth) {
          parts.push([start, at]);
          start = at + 1;
          if (sign === ")") break;
        }
      }
      const end = at + 1;
      const run = (part: [number, number] | undefined): Value => {
        if (!part) return false;
        at = part[0];
        const value = single(compare());
        if (at !== part[1]) throw new Unsupported();
        return value;
      };
      let value: Value;
      if (key === "IF") value = run(parts[0]) ? run(parts[1]) : run(parts[2]);
      else {
        // A division by zero is an error in a spreadsheet. Anything else unknown stays unknown.
        try {
          value = run(parts[0]);
          if (typeof value === "number" && !Number.isFinite(value)) throw new DivisionByZero();
        } catch (error) {
          if (!(error instanceof DivisionByZero)) throw error;
          value = run(parts[1]);
        }
      }
      at = end;
      return value;
    }
    function percent(): Value | Range {
      let value = atom();
      while (take("%")) value = number(single(value)) / 100;
      return value;
    }
    function power(): Value | Range {
      let value = percent();
      while (take("^")) value = number(single(value)) ** number(single(percent()));
      return value;
    }
    function product(): Value | Range {
      let value = power();
      for (let sign; (sign = take("*", "/"));) {
        const right = number(single(power()));
        value = sign === "*" ? number(single(value)) * right : number(single(value)) / right;
      }
      return value;
    }
    function sum(): Value | Range {
      let value = product();
      for (let sign; (sign = take("+", "-"));) {
        const right = number(single(product()));
        value = sign === "+" ? number(single(value)) + right : number(single(value)) - right;
      }
      return value;
    }
    function join(): Value | Range {
      let value = sum();
      while (take("&")) value = String(single(value) ?? "") + String(single(sum()) ?? "");
      return value;
    }
    function compare(): Value | Range {
      let value = join();
      for (let sign; (sign = take("=", "<>", "<", ">", "<=", ">="));) {
        const left = single(value);
        const right = single(join());
        if (typeof left !== typeof right) throw new Unsupported();
        const [a, b] = typeof left === "string" ? [left.toLowerCase(), String(right).toLowerCase()] : [left!, right!];
        value = sign === "=" ? a === b : sign === "<>" ? a !== b : sign === "<" ? a < b : sign === ">" ? a > b : sign === "<=" ? a <= b : a >= b;
      }
      return value;
    }
    const value = single(compare());
    if (at !== list.length) throw new Unsupported();
    return value;
  }

  return (sheet: string, row: number, column: number): Value | undefined | { error: typeof DIV } => {
    try {
      return cell(sheet.toLowerCase(), row, column);
    } catch (error) {
      return error instanceof DivisionByZero ? { error: DIV } : undefined;
    }
  };
}
