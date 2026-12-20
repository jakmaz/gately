import type { Edge, Node } from "@xyflow/react";
import { layoutCircuit } from "./circuit-layout";
import type { GateNodeProps } from "./types";

/*
 * A small language for describing circuits as text:
 *
 *   # comments start with # or //
 *   in a, b                  toggle inputs
 *   push p                   push-button inputs
 *   clock clk 2hz            a clock (0.5hz, 1hz, 2hz, 5hz, 10hz or any period such as 250ms)
 *   tick step                a single-pulse input
 *   sum   = a xor b          gates as operators: and or xor nand nor xnor not   (also & | ^ !)
 *   carry = a and b
 *   q, qn = dff(sum, clk)    gates as calls: not buf and or xor nand nor xnor xnor3 mux dmux
 *                            dff tff jkff dlatch
 *   out sum, carry           outputs; `out y = a and b` defines and exposes y in one step
 *
 * Signals can be used before they are defined, so feedback loops are written naturally.
 * `_` stands for an unconnected pin.
 */

export interface ParseError {
  line: number;
  message: string;
}

export type ParseResult =
  | { ok: true; nodes: Node<GateNodeProps>[]; edges: Edge[] }
  | { ok: false; errors: ParseError[] };

export interface ParseOptions {
  /** Produces node ids; defaults to n1, n2, ... */
  makeId?: () => string;
}

interface GateSpec {
  type: string;
  inputs: number;
  outputs: number;
}

const GATES: Record<string, GateSpec> = {
  not: { type: "notGate", inputs: 1, outputs: 1 },
  buf: { type: "buffGate", inputs: 1, outputs: 1 },
  and: { type: "andGate", inputs: 2, outputs: 1 },
  or: { type: "orGate", inputs: 2, outputs: 1 },
  nand: { type: "nandGate", inputs: 2, outputs: 1 },
  nor: { type: "norGate", inputs: 2, outputs: 1 },
  xor: { type: "xorGate", inputs: 2, outputs: 1 },
  xnor: { type: "xnorGate", inputs: 2, outputs: 1 },
  xnor3: { type: "xnor3Gate", inputs: 3, outputs: 1 },
  mux: { type: "muxGate", inputs: 3, outputs: 1 },
  dmux: { type: "dmuxGate", inputs: 2, outputs: 2 },
  dff: { type: "dffGate", inputs: 2, outputs: 2 },
  tff: { type: "tffGate", inputs: 2, outputs: 2 },
  jkff: { type: "jkffGate", inputs: 3, outputs: 2 },
  dlatch: { type: "dlatchGate", inputs: 2, outputs: 2 },
};

/** Calls with more than two arguments are chained: and(a, b, c) is and(and(a, b), c). */
const CHAINABLE = new Set(["and", "or", "xor"]);

const KEYWORDS = new Set(["in", "input", "push", "clock", "tick", "out", "output"]);
const OPERATOR_WORDS = new Set(["and", "or", "xor", "nand", "nor", "xnor", "not"]);
const SYMBOL_OPERATORS: Record<string, string> = { "|": "or", "^": "xor", "&": "and" };

const OR_LEVEL = new Set(["or", "nor"]);
const XOR_LEVEL = new Set(["xor", "xnor"]);
const AND_LEVEL = new Set(["and", "nand"]);

const MIN_PERIOD_MS = 50;
const MAX_PERIOD_MS = 10_000;
const DEFAULT_PERIOD_MS = 1000;

const isReserved = (name: string) => KEYWORDS.has(name.toLowerCase()) || OPERATOR_WORDS.has(name.toLowerCase());

interface Token {
  kind: "ident" | "number" | "symbol";
  text: string;
}

class SyntaxFailure extends Error {}

function tokenize(source: string): Token[] {
  const comment = source.search(/#|\/\//);
  const line = comment === -1 ? source : source.slice(0, comment);
  const tokens: Token[] = [];
  const pattern = /\s+|([A-Za-z_][A-Za-z0-9_]*)|([0-9][0-9.]*[A-Za-z]*)|([(),=!~&|^])|(.)/y;

  for (let match = pattern.exec(line); match !== null; match = pattern.exec(line)) {
    if (match[1]) tokens.push({ kind: "ident", text: match[1] });
    else if (match[2]) tokens.push({ kind: "number", text: match[2] });
    else if (match[3]) tokens.push({ kind: "symbol", text: match[3] });
    else if (match[4]) throw new SyntaxFailure(`Unexpected character "${match[4]}"`);
    if (pattern.lastIndex >= line.length) break;
  }
  return tokens;
}

type Expr =
  | { kind: "ref"; name: string }
  | { kind: "not"; arg: Expr }
  | { kind: "bin"; op: string; left: Expr; right: Expr }
  | { kind: "call"; fn: string; args: Expr[] };

type Statement =
  | { kind: "decl"; what: "in" | "push" | "clock" | "tick"; names: string[]; period?: number; line: number }
  | { kind: "out"; names: string[]; line: number }
  | { kind: "assign"; targets: string[]; expr: Expr; exposed: boolean; line: number };

class LineParser {
  private position = 0;

  constructor(private readonly tokens: Token[]) {}

  get done() {
    return this.position >= this.tokens.length;
  }

  peek(offset = 0): Token | undefined {
    return this.tokens[this.position + offset];
  }

  next(): Token {
    const token = this.tokens[this.position];
    if (!token) throw new SyntaxFailure("The line ends too soon");
    this.position += 1;
    return token;
  }

  isSymbol(text: string, offset = 0) {
    const token = this.peek(offset);
    return token?.kind === "symbol" && token.text === text;
  }

  expectSymbol(text: string) {
    const token = this.peek();
    if (token?.kind !== "symbol" || token.text !== text) {
      throw new SyntaxFailure(token ? `Expected "${text}" but found "${token.text}"` : `Expected "${text}"`);
    }
    this.position += 1;
  }

  expectEnd() {
    const token = this.peek();
    if (token) throw new SyntaxFailure(`Unexpected "${token.text}"`);
  }

  name(): string {
    const token = this.next();
    if (token.kind !== "ident") throw new SyntaxFailure(`Expected a name but found "${token.text}"`);
    if (token.text === "_") throw new SyntaxFailure('"_" stands for an unconnected pin and cannot be a name');
    if (isReserved(token.text)) throw new SyntaxFailure(`"${token.text}" is a reserved word and cannot be a name`);
    return token.text;
  }

  names(): string[] {
    const names = [this.name()];
    while (this.isSymbol(",")) {
      this.position += 1;
      names.push(this.name());
    }
    return names;
  }

  statement(line: number): Statement {
    const first = this.peek();
    if (!first) throw new SyntaxFailure("Empty statement");
    const word = first.kind === "ident" ? first.text.toLowerCase() : "";
    const following = this.peek(1);
    // A keyword starts a declaration only when a name follows; otherwise it is a misuse of a reserved word.
    const declaration = KEYWORDS.has(word) && following?.kind === "ident";

    if (declaration && (word === "in" || word === "input")) {
      this.position += 1;
      const names = this.names();
      this.expectEnd();
      return { kind: "decl", what: "in", names, line };
    }
    if (declaration && (word === "push" || word === "tick")) {
      this.position += 1;
      const names = this.names();
      this.expectEnd();
      return { kind: "decl", what: word, names, line };
    }
    if (declaration && word === "clock") {
      this.position += 1;
      const names = [this.name()];
      let period: number | undefined;
      const rate = this.peek();
      if (rate) {
        this.position += 1;
        period = parsePeriod(rate.text);
      }
      this.expectEnd();
      return { kind: "decl", what: "clock", names, period, line };
    }
    if (declaration && (word === "out" || word === "output")) {
      this.position += 1;
      const names = this.names();
      if (this.isSymbol("=")) {
        const [target] = names;
        if (names.length !== 1 || !target) throw new SyntaxFailure("An output assignment names a single signal");
        this.position += 1;
        const expr = this.expression();
        this.expectEnd();
        return { kind: "assign", targets: [target], expr, exposed: true, line };
      }
      this.expectEnd();
      return { kind: "out", names, line };
    }

    const targets = this.names();
    this.expectSymbol("=");
    const expr = this.expression();
    this.expectEnd();
    return { kind: "assign", targets, expr, exposed: false, line };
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
      this.position += 1;
      left = { kind: "bin", op, left, right: operand() };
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
      return { kind: "not", arg: this.unary() };
    }
    return this.primary();
  }

  private primary(): Expr {
    const token = this.next();
    if (token.kind === "symbol" && token.text === "(") {
      const inner = this.expression();
      this.expectSymbol(")");
      return inner;
    }
    if (token.kind === "number") {
      throw new SyntaxFailure(
        `Constants are not supported ("${token.text}"). Use an input, or _ for an unconnected pin`,
      );
    }
    if (token.kind !== "ident") throw new SyntaxFailure(`Unexpected "${token.text}"`);

    if (this.isSymbol("(")) {
      const fn = token.text.toLowerCase();
      if (!GATES[fn]) throw new SyntaxFailure(`Unknown gate "${token.text}"`);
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
      return { kind: "call", fn, args };
    }
    if (token.text !== "_" && isReserved(token.text)) {
      throw new SyntaxFailure(`"${token.text}" is a reserved word and cannot be used as a signal`);
    }
    return { kind: "ref", name: token.text };
  }
}

function parsePeriod(text: string): number {
  const match = /^(\d+(?:\.\d+)?)(hz|ms)$/i.exec(text);
  if (!match?.[1] || !match[2]) throw new SyntaxFailure(`"${text}" is not a clock rate. Try 2hz or 500ms`);
  const amount = Number(match[1]);
  const period = Math.round(match[2].toLowerCase() === "hz" ? 1000 / amount : amount);
  if (!Number.isFinite(period) || period < MIN_PERIOD_MS || period > MAX_PERIOD_MS) {
    throw new SyntaxFailure(`A clock period must be between ${MIN_PERIOD_MS} ms and ${MAX_PERIOD_MS / 1000} s`);
  }
  return period;
}

type Source =
  | { kind: "node"; id: string; handle: string }
  | { kind: "name"; name: string; line: number }
  | { kind: "none" };

/** Turns circuit text into nodes and wires, already laid out. Never throws: problems come back as errors. */
export function parseCircuit(text: string, options: ParseOptions = {}): ParseResult {
  let counter = 0;
  const makeId = options.makeId ?? (() => `n${++counter}`);
  const errors: ParseError[] = [];

  const statements: Statement[] = [];
  text.split(/\r?\n/).forEach((source, index) => {
    const line = index + 1;
    try {
      const tokens = tokenize(source);
      if (tokens.length > 0) statements.push(new LineParser(tokens).statement(line));
    } catch (error) {
      if (!(error instanceof SyntaxFailure)) throw error;
      errors.push({ line, message: error.message });
    }
  });

  const nodes: Node<GateNodeProps>[] = [];
  const edges: Edge[] = [];
  const wires: { source: Source; target: string; handle: string }[] = [];
  const signals = new Map<string, Source>();
  const definedAt = new Map<string, number>();

  const fail = (line: number, message: string) => errors.push({ line, message });

  const addNode = (type: string, label: string, extra: Partial<GateNodeProps> = {}) => {
    const id = makeId();
    nodes.push({ id, type, position: { x: 0, y: 0 }, data: { label, state: false, ...extra } });
    return id;
  };

  const define = (name: string, source: Source, line: number) => {
    const previous = definedAt.get(name);
    if (previous !== undefined) {
      fail(line, `"${name}" is already defined on line ${previous}`);
      return;
    }
    definedAt.set(name, line);
    signals.set(name, source);
  };

  const connect = (source: Source, target: string, handle: string) => {
    if (source.kind !== "none") wires.push({ source, target, handle });
  };

  const gate = (fn: string, args: Source[], line: number): Source => {
    const spec = GATES[fn];
    if (!spec) return { kind: "none" };
    if (args.length !== spec.inputs && !(CHAINABLE.has(fn) && args.length > spec.inputs)) {
      fail(line, `${fn}() takes ${spec.inputs} input${spec.inputs === 1 ? "" : "s"}, but ${args.length} given`);
      return { kind: "none" };
    }
    // and(a, b, c) becomes and(and(a, b), c).
    if (CHAINABLE.has(fn) && args.length > spec.inputs) {
      const [first = { kind: "none" as const }, second = { kind: "none" as const }, ...rest] = args;
      let result = gate(fn, [first, second], line);
      for (const extra of rest) result = gate(fn, [result, extra], line);
      return result;
    }
    const id = addNode(spec.type, fn.toUpperCase());
    args.forEach((arg, index) => {
      connect(arg, id, `input-${index}`);
    });
    return { kind: "node", id, handle: "output-0" };
  };

  const emit = (expr: Expr, line: number): Source => {
    switch (expr.kind) {
      case "ref":
        return expr.name === "_" ? { kind: "none" } : { kind: "name", name: expr.name, line };
      case "not":
        return gate("not", [emit(expr.arg, line)], line);
      case "bin":
        return gate(expr.op, [emit(expr.left, line), emit(expr.right, line)], line);
      case "call":
        return gate(
          expr.fn,
          expr.args.map((arg) => emit(arg, line)),
          line,
        );
    }
  };

  const setLabel = (id: string, label: string) => {
    const node = nodes.find((candidate) => candidate.id === id);
    if (node) node.data = { ...node.data, label };
  };

  for (const statement of statements) {
    if (statement.kind === "decl") {
      for (const name of statement.names) {
        const type = { in: "toggleNode", push: "pushNode", clock: "clockNode", tick: "tickNode" }[statement.what];
        const extra: Partial<GateNodeProps> =
          statement.what === "clock" ? { period: statement.period ?? DEFAULT_PERIOD_MS, running: true } : {};
        define(name, { kind: "node", id: addNode(type, name, extra), handle: "output" }, statement.line);
      }
    }
  }

  for (const statement of statements) {
    if (statement.kind === "assign") {
      const { expr, targets, line } = statement;
      const multi = expr.kind === "call" ? (GATES[expr.fn]?.outputs ?? 1) : 1;
      if (targets.length > multi) {
        fail(
          line,
          `${targets.length} names are assigned but only ${multi} output${multi === 1 ? " is" : "s are"} produced`,
        );
        continue;
      }
      const source = emit(expr, line);
      if (source.kind === "node") {
        const [first] = targets;
        if (first) setLabel(source.id, first);
        targets.forEach((target, index) => {
          define(target, { kind: "node", id: source.id, handle: `output-${index}` }, line);
        });
      } else if (source.kind === "name" || source.kind === "none") {
        const [target] = targets;
        if (target) define(target, source, line);
      }
      if (statement.exposed) {
        const [target] = targets;
        if (target) connect({ kind: "name", name: target, line }, addNode("outputNode", target), "input");
      }
    } else if (statement.kind === "out") {
      for (const name of statement.names) {
        connect({ kind: "name", name, line: statement.line }, addNode("outputNode", name), "input");
      }
    }
  }

  const resolve = (source: Source, seen: Set<string> = new Set()): { id: string; handle: string } | undefined => {
    if (source.kind === "node") return { id: source.id, handle: source.handle };
    if (source.kind === "none") return undefined;
    const target = signals.get(source.name);
    if (!target) {
      fail(source.line, `Unknown signal "${source.name}"`);
      return undefined;
    }
    if (seen.has(source.name)) {
      fail(source.line, `"${source.name}" is defined in terms of itself`);
      return undefined;
    }
    return resolve(target, new Set(seen).add(source.name));
  };

  for (const wire of wires) {
    const from = resolve(wire.source);
    if (from) {
      edges.push({
        id: makeId(),
        source: from.id,
        sourceHandle: from.handle,
        target: wire.target,
        targetHandle: wire.handle,
      });
    }
  }

  if (errors.length > 0) return { ok: false, errors: [...errors].sort((a, b) => a.line - b.line) };
  return { ok: true, nodes: layoutCircuit(nodes, edges), edges };
}

// --- circuit -> text -------------------------------------------------------------------------

const TYPE_TO_FN: Record<string, string> = Object.fromEntries(
  Object.entries(GATES).map(([fn, spec]) => [spec.type, fn]),
);
const INFIX = new Set(["and", "or", "xor", "nand", "nor", "xnor"]);
// Labels a gate gets when nobody renamed it; they say nothing about the gate's role, so they are not reused as names.
const DEFAULT_GATE_LABELS = new Set([...Object.keys(GATES), "buffer", "buff", "d ff", "t ff", "jk ff", "d latch"]);

export interface DecompileResult {
  text: string;
  /** Nodes that cannot be written as text, such as buses and custom components. */
  skipped: string[];
}

const handleIndex = (handle: string | null | undefined, prefix: string) => {
  if (!handle || handle === prefix) return 0;
  const index = Number.parseInt(handle.slice(prefix.length + 1), 10);
  return Number.isFinite(index) && index >= 0 ? index : 0;
};

function toIdentifier(label: string) {
  const cleaned = label
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (cleaned === "") return "";
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned;
}

/** Writes a circuit as text in the language `parseCircuit` reads. */
export function circuitToText(nodes: Node<GateNodeProps>[], edges: Edge[]): DecompileResult {
  const skipped: string[] = [];
  const supported = nodes.filter((node) => {
    const known =
      ["toggleNode", "pushNode", "clockNode", "tickNode", "outputNode"].includes(node.type ?? "") ||
      (node.type !== undefined && node.type in TYPE_TO_FN);
    if (!known) skipped.push(node.data.label);
    return known;
  });
  const ids = new Set(supported.map((node) => node.id));

  const used = new Set<string>();
  const uniqueName = (base: string, fallback: string) => {
    let candidate = base === "" || isReserved(base) ? fallback : base;
    for (let n = 2; used.has(candidate); n++) candidate = `${base || fallback}_${n}`;
    used.add(candidate);
    return candidate;
  };

  const names = new Map<string, string>();
  const counters = { in: 0, g: 0 };
  const inputTypes = ["toggleNode", "pushNode", "clockNode", "tickNode"];
  for (const node of supported.filter((candidate) => candidate.type !== "outputNode")) {
    const isInput = inputTypes.includes(node.type ?? "");
    const label = node.data.label;
    const reusable = isInput || !DEFAULT_GATE_LABELS.has(label.trim().toLowerCase());
    const fallback = isInput ? `in${++counters.in}` : `g${++counters.g}`;
    names.set(node.id, uniqueName(reusable ? toIdentifier(label) : "", fallback));
  }

  const incoming = new Map<string, Map<number, { id: string; port: number }>>();
  for (const edge of edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) continue;
    const inputs = incoming.get(edge.target) ?? new Map();
    inputs.set(handleIndex(edge.targetHandle, "input"), {
      id: edge.source,
      port: handleIndex(edge.sourceHandle, "output"),
    });
    incoming.set(edge.target, inputs);
  }

  const signalName = (source: { id: string; port: number } | undefined) => {
    if (!source) return "_";
    const base = names.get(source.id) ?? "_";
    return source.port === 0 ? base : `${base}_${source.port}`;
  };

  const lines: string[] = [];
  const byPosition = (a: Node<GateNodeProps>, b: Node<GateNodeProps>) =>
    a.position.x - b.position.x || a.position.y - b.position.y;
  const ofType = (type: string) => supported.filter((node) => node.type === type).sort(byPosition);

  const toggles = ofType("toggleNode");
  if (toggles.length > 0) lines.push(`in ${toggles.map((node) => names.get(node.id)).join(", ")}`);
  const pushes = ofType("pushNode");
  if (pushes.length > 0) lines.push(`push ${pushes.map((node) => names.get(node.id)).join(", ")}`);
  for (const node of ofType("clockNode")) {
    const period = node.data.period ?? DEFAULT_PERIOD_MS;
    lines.push(`clock ${names.get(node.id)} ${period}ms`);
  }
  const ticks = ofType("tickNode");
  if (ticks.length > 0) lines.push(`tick ${ticks.map((node) => names.get(node.id)).join(", ")}`);

  const gates = supported.filter((node) => node.type !== undefined && node.type in TYPE_TO_FN).sort(byPosition);
  if (lines.length > 0 && gates.length > 0) lines.push("");
  for (const node of gates) {
    const fn = TYPE_TO_FN[node.type ?? ""];
    const spec = fn ? GATES[fn] : undefined;
    if (!fn || !spec) continue;
    const name = names.get(node.id) ?? "_";
    const args = Array.from({ length: spec.inputs }, (_, index) => signalName(incoming.get(node.id)?.get(index)));
    const outputs = Array.from({ length: spec.outputs }, (_, index) => (index === 0 ? name : `${name}_${index}`));

    if (spec.outputs === 1 && fn === "not") lines.push(`${name} = not ${args[0]}`);
    else if (spec.outputs === 1 && INFIX.has(fn)) lines.push(`${name} = ${args[0]} ${fn} ${args[1]}`);
    else lines.push(`${outputs.join(", ")} = ${fn}(${args.join(", ")})`);
  }

  const outputNodes = ofType("outputNode");
  if (outputNodes.length > 0) {
    if (lines.length > 0) lines.push("");
    const plain: string[] = [];
    for (const node of outputNodes) {
      const source = incoming.get(node.id)?.get(0);
      const wired = signalName(source);
      const label = toIdentifier(node.data.label);
      if (source && label === wired) plain.push(label);
      else {
        if (plain.length > 0) lines.push(`out ${plain.splice(0).join(", ")}`);
        lines.push(`out ${uniqueName(label, `q${node.id}`)} = ${wired}`);
      }
    }
    if (plain.length > 0) lines.push(`out ${plain.join(", ")}`);
  }

  return { text: lines.length > 0 ? `${lines.join("\n")}\n` : "", skipped };
}
