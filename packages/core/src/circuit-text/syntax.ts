import type { Expr, ModuleDef, NameItem, Statement } from "./ast";
import { GATES, isReserved, KEYWORDS, MAX_PERIOD_MS, MIN_PERIOD_MS } from "./gates";
import { SyntaxFailure, type Token, tokenize } from "./lexer";

export interface ParseError {
  line: number;
  /** 1-based column, when the problem is at a specific place in the line. */
  column?: number;
  message: string;
}

// Operators bind in three levels, loosest first: or/nor, then xor/xnor, then and/nand. `not` binds tightest.
// So `a or b and c` means `a or (b and c)`, as in most hardware languages.
const SYMBOL_OPERATORS: Record<string, string> = { "|": "or", "^": "xor", "&": "and" };
const OR_LEVEL = new Set(["or", "nor"]);
const XOR_LEVEL = new Set(["xor", "xnor"]);
const AND_LEVEL = new Set(["and", "nand"]);

const BASES: Record<string, number> = { b: 2, o: 8, d: 10, h: 16 };

/**
 * Reads a number as bits, most significant first. A bare 0 or 1 is one bit; anything wider must say how
 * wide it is (4'd5, 4'hA, 0b0101, 0xF), because "5" alone could be 3 bits or 32.
 */
function literal(token: Token): boolean[] {
  const text = token.text;
  const fail = (message: string) => new SyntaxFailure(message, token.line, token.col);
  if (text === "0" || text === "1") return [text === "1"];

  const sized = /^(\d+)'([bodh])([0-9a-f_]+)$/i.exec(text);
  if (sized?.[1] && sized[2] && sized[3]) {
    const width = Number(sized[1]);
    const base = BASES[sized[2].toLowerCase()] ?? 10;
    if (width < 1 || width > 32) throw fail(`A width must be between 1 and 32 bits, not ${width}`);
    let value = 0n;
    for (const digit of sized[3].replaceAll("_", "")) {
      const parsed = Number.parseInt(digit, 16);
      if (parsed >= base) throw fail(`"${digit}" is not a base-${base} digit in ${text}`);
      value = value * BigInt(base) + BigInt(parsed);
    }
    if (value >= 1n << BigInt(width)) throw fail(`${text} does not fit in ${width} bits`);
    return Array.from({ length: width }, (_, index) => ((value >> BigInt(width - 1 - index)) & 1n) === 1n);
  }

  const binary = /^0b([01_]+)$/i.exec(text);
  if (binary?.[1]) return [...binary[1].replaceAll("_", "")].map((digit) => digit === "1");

  const hex = /^0x([0-9a-f_]+)$/i.exec(text);
  if (hex?.[1]) {
    return [...hex[1].replaceAll("_", "")].flatMap((digit) => {
      const value = Number.parseInt(digit, 16);
      return [8, 4, 2, 1].map((bit) => (value & bit) !== 0);
    });
  }

  if (/^\d+$/.test(text)) throw fail(`Write the width of "${text}", for example 4'd${text}, 0b0101 or 0x5`);
  throw fail(`"${text}" is not a valid number`);
}

function period(token: Token): number {
  const match = /^(\d+(?:\.\d+)?)(hz|ms)$/i.exec(token.text);
  if (!match?.[1] || !match[2]) {
    throw new SyntaxFailure(`"${token.text}" is not a clock rate. Try 2hz or 500ms`, token.line, token.col);
  }
  const amount = Number(match[1]);
  const value = Math.round(match[2].toLowerCase() === "hz" ? 1000 / amount : amount);
  if (!Number.isFinite(value) || value < MIN_PERIOD_MS || value > MAX_PERIOD_MS) {
    throw new SyntaxFailure(
      `A clock period must be between ${MIN_PERIOD_MS} ms and ${MAX_PERIOD_MS / 1000} s`,
      token.line,
      token.col,
    );
  }
  return value;
}

/** Reads the tokens of one line into a statement or expression. Errors are thrown as SyntaxFailure with a column. */
class LineParser {
  private position = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly line: number,
  ) {}

  private fail(message: string, token?: Token): SyntaxFailure {
    if (token) return new SyntaxFailure(message, this.line, token.col);
    const last = this.tokens[this.tokens.length - 1];
    return new SyntaxFailure(message, this.line, last ? last.col + last.text.length : 1);
  }

  peek(offset = 0): Token | undefined {
    return this.tokens[this.position + offset];
  }

  next(): Token {
    const token = this.tokens[this.position];
    if (!token) throw this.fail("The line ends too soon");
    this.position += 1;
    return token;
  }

  isSymbol(text: string, offset = 0) {
    const token = this.peek(offset);
    return token?.kind === "symbol" && token.text === text;
  }

  private isWord(word: string, offset = 0) {
    const token = this.peek(offset);
    return token?.kind === "ident" && token.text.toLowerCase() === word;
  }

  expectSymbol(text: string) {
    const token = this.peek();
    if (token?.kind !== "symbol" || token.text !== text) {
      throw this.fail(token ? `Expected "${text}" but found "${token.text}"` : `Expected "${text}"`, token);
    }
    this.position += 1;
  }

  expectEnd() {
    const token = this.peek();
    if (token) throw this.fail(`Unexpected "${token.text}"`, token);
  }

  private integer(): number {
    const token = this.next();
    if (token.kind !== "number" || !/^\d+$/.test(token.text))
      throw this.fail(`Expected a whole number, found "${token.text}"`, token);
    return Number(token.text);
  }

  name(): NameItem {
    const token = this.next();
    if (token.kind !== "ident") throw this.fail(`Expected a name but found "${token.text}"`, token);
    if (token.text === "_") throw this.fail('"_" stands for an unconnected pin and cannot be a name', token);
    if (isReserved(token.text)) throw this.fail(`"${token.text}" is a reserved word and cannot be a name`, token);
    return { name: token.text, col: token.col };
  }

  /** A name with an optional bus width: `a` or `a[4]`. */
  item(): NameItem {
    const item = this.name();
    if (this.isSymbol("[")) {
      this.position += 1;
      item.width = this.integer();
      this.expectSymbol("]");
    }
    return item;
  }

  items(): NameItem[] {
    const items = [this.item()];
    while (this.isSymbol(",")) {
      this.position += 1;
      items.push(this.item());
    }
    return items;
  }

  names(): NameItem[] {
    const names = [this.name()];
    while (this.isSymbol(",")) {
      this.position += 1;
      names.push(this.name());
    }
    return names;
  }

  statement(line: number): Statement {
    const first = this.peek();
    if (!first) throw this.fail("Empty statement");
    const word = first.kind === "ident" ? first.text.toLowerCase() : "";
    // A keyword starts a declaration only when a name follows (`in a`). Without one, as in `in = 1`, the line is
    // parsed as an assignment so the reserved-word error points at the keyword.
    const declaration = KEYWORDS.has(word) && this.peek(1)?.kind === "ident";

    if (declaration && (word === "in" || word === "input")) {
      this.position += 1;
      const items = this.items();
      let init: { bits: boolean[]; col: number } | undefined;
      if (this.isSymbol("=")) {
        const equals = this.next();
        const [only] = items;
        if (items.length !== 1 || !only) throw this.fail("A starting value goes with a single input", equals);
        const value = this.expression();
        if (value.kind !== "lit") throw this.fail("A starting value must be a number such as 1 or 4'd5", equals);
        init = { bits: value.bits, col: value.col };
      }
      this.expectEnd();
      return { kind: "decl", what: "in", items, init, line };
    }
    if (declaration && (word === "push" || word === "tick")) {
      this.position += 1;
      const items = this.items();
      this.expectEnd();
      return { kind: "decl", what: word, items, line };
    }
    if (declaration && word === "clock") {
      this.position += 1;
      const items = [this.item()];
      const rate = this.peek();
      let value: number | undefined;
      if (rate) {
        this.position += 1;
        value = period(rate);
      }
      this.expectEnd();
      return { kind: "decl", what: "clock", items, period: value, line };
    }
    if (declaration && (word === "out" || word === "output")) {
      this.position += 1;
      const items = this.items();
      if (this.isSymbol("=")) {
        const equals = this.next();
        const [only] = items;
        if (items.length !== 1 || !only) throw this.fail("An output assignment names a single signal", equals);
        const expr = this.expression();
        this.expectEnd();
        return { kind: "assign", targets: [{ name: only.name, col: only.col }], expr, exposed: only, line };
      }
      this.expectEnd();
      return { kind: "out", items, line };
    }

    const targets = this.names();
    // `q <= d on clk` is a register. `on` is not reserved: it only means something right here, after the data.
    if (this.isSymbol("<=")) {
      const arrow = this.next();
      const [target] = targets;
      if (targets.length !== 1 || !target) throw this.fail("A register assignment names a single signal", arrow);
      const data = this.expression();
      if (!this.isWord("on")) throw this.fail('A register needs a clock: write "q <= d on clk"', this.peek() ?? arrow);
      this.position += 1;
      const clock = this.expression();
      this.expectEnd();
      return {
        kind: "assign",
        targets,
        expr: { kind: "call", fn: "dff", args: [data, clock], col: target.col },
        line,
      };
    }
    this.expectSymbol("=");
    const expr = this.expression();
    this.expectEnd();
    return { kind: "assign", targets, expr, line };
  }

  module(line: number): ModuleDef {
    const keyword = this.next();
    const name = this.name();
    this.expectSymbol("(");
    const params: NameItem[] = [];
    if (!this.isSymbol(")")) {
      params.push(this.item());
      while (this.isSymbol(",")) {
        this.position += 1;
        params.push(this.item());
      }
    }
    this.expectSymbol(")");
    const outputs: NameItem[] = [];
    if (this.isSymbol("->")) {
      this.position += 1;
      if (this.isSymbol("(")) {
        this.position += 1;
        outputs.push(this.item());
        while (this.isSymbol(",")) {
          this.position += 1;
          outputs.push(this.item());
        }
        this.expectSymbol(")");
      } else {
        outputs.push(this.item());
      }
    }
    this.expectEnd();
    return { name: name.name, col: keyword.col, params, outputs, body: [], line };
  }

  expression(): Expr {
    return this.binary(OR_LEVEL, () => this.binary(XOR_LEVEL, () => this.binary(AND_LEVEL, () => this.unary())));
  }

  private operator(): string | undefined {
    const token = this.peek();
    if (!token) return undefined;
    if (token.kind === "ident") return token.text.toLowerCase();
    if (token.kind === "symbol") return SYMBOL_OPERATORS[token.text];
    return undefined;
  }

  private binary(level: Set<string>, operand: () => Expr): Expr {
    let left = operand();
    for (let op = this.operator(); op !== undefined && level.has(op); op = this.operator()) {
      const token = this.next();
      left = { kind: "bin", op, left, right: operand(), col: token.col };
    }
    return left;
  }

  private unary(): Expr {
    const token = this.peek();
    const negation =
      token &&
      ((token.kind === "ident" && token.text.toLowerCase() === "not") ||
        (token.kind === "symbol" && (token.text === "!" || token.text === "~")));
    if (negation) {
      this.position += 1;
      return { kind: "not", arg: this.unary(), col: token.col };
    }
    return this.postfix();
  }

  /** `a[2]` picks a bit and `a[3:1]` a range, counting from the least significant bit. */
  private postfix(): Expr {
    let base = this.primary();
    while (this.isSymbol("[")) {
      const open = this.next();
      const hi = this.integer();
      let lo = hi;
      if (this.isSymbol(":")) {
        this.position += 1;
        lo = this.integer();
      }
      this.expectSymbol("]");
      if (hi < lo) throw this.fail(`A range counts down: write [${lo}:${hi}] as [${hi}:${lo}]`, open);
      base = { kind: "index", base, hi, lo, col: open.col };
    }
    return base;
  }

  private primary(): Expr {
    const token = this.next();
    if (token.kind === "symbol" && token.text === "(") {
      const inner = this.expression();
      this.expectSymbol(")");
      return inner;
    }
    if (token.kind === "symbol" && token.text === "{") {
      const parts = [this.expression()];
      while (this.isSymbol(",")) {
        this.position += 1;
        parts.push(this.expression());
      }
      this.expectSymbol("}");
      return { kind: "concat", parts, col: token.col };
    }
    if (token.kind === "number") return { kind: "lit", bits: literal(token), col: token.col };
    if (token.kind !== "ident") throw this.fail(`Unexpected "${token.text}"`, token);

    if (this.isSymbol("(")) {
      this.position += 1;
      const args: Expr[] = [];
      if (!this.isSymbol(")")) {
        args.push(this.expression());
        while (this.isSymbol(",")) {
          this.position += 1;
          args.push(this.expression());
        }
      }
      this.expectSymbol(")");
      // Built-in gates are case-insensitive (AND(a, b) works), but module names keep their case.
      const fn = GATES[token.text.toLowerCase()] ? token.text.toLowerCase() : token.text;
      return { kind: "call", fn, args, col: token.col };
    }
    if (token.text !== "_" && isReserved(token.text)) {
      throw this.fail(`"${token.text}" is a reserved word and cannot be used as a signal`, token);
    }
    return { kind: "ref", name: token.text, col: token.col };
  }
}

export interface Program {
  statements: Statement[];
  modules: ModuleDef[];
  errors: ParseError[];
}

/** Reads the whole text: top-level statements and `module ... end` blocks. Collects every syntax error. */
export function parseProgram(text: string): Program {
  const statements: Statement[] = [];
  const modules: ModuleDef[] = [];
  const errors: ParseError[] = [];
  let open: ModuleDef | undefined;
  // After a bad module header its body is skipped, so one typo does not bury the real errors.
  let skipping = false;

  const report = (error: unknown, line: number) => {
    if (!(error instanceof SyntaxFailure)) throw error;
    errors.push({ line, column: error.col, message: error.message });
  };

  text.split(/\r?\n/).forEach((source, index) => {
    const line = index + 1;
    let tokens: Token[];
    try {
      tokens = tokenize(source, line);
    } catch (error) {
      report(error, line);
      return;
    }
    const [first] = tokens;
    if (!first) return;
    const word = first.kind === "ident" ? first.text.toLowerCase() : "";

    if (word === "end" && tokens.length === 1) {
      if (open) modules.push(open);
      else if (!skipping) errors.push({ line, column: first.col, message: '"end" closes a module, but none is open' });
      open = undefined;
      skipping = false;
      return;
    }
    if (word === "module" && tokens[1]?.kind === "ident") {
      if (open || skipping) {
        errors.push({ line, column: first.col, message: "Modules cannot be nested. Close the open module with end" });
        return;
      }
      try {
        open = new LineParser(tokens, line).module(line);
      } catch (error) {
        report(error, line);
        skipping = true;
      }
      return;
    }
    if (skipping) return;
    try {
      const statement = new LineParser(tokens, line).statement(line);
      (open ? open.body : statements).push(statement);
    } catch (error) {
      report(error, line);
    }
  });

  if (open)
    errors.push({ line: open.line, column: open.col, message: `Module "${open.name}" is missing its end line` });
  return { statements, modules, errors };
}
