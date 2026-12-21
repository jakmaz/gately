import type { Edge, Node } from "@xyflow/react";
import { bitsToValue } from "../bits";
import { layoutCircuit, nodeHeight } from "../circuit-layout";
import type { ComponentDefinition, GateNodeProps } from "../types";
import type { Expr, ModuleDef, NameItem, Statement } from "./ast";
import { CHAINABLE, DEFAULT_PERIOD_MS, GATES, MAX_BUS_BITS, MIN_BUS_BITS } from "./gates";
import type { ParseError } from "./syntax";

/** Where a signal's bit comes from. Names are resolved at the end, so signals can be used before they are defined. */
type Source =
  | { kind: "node"; id: string; handle: string }
  | { kind: "name"; name: string; index: number; line: number; col: number }
  | { kind: "const"; value: boolean }
  | { kind: "none" };

/** The bits of a signal, most significant first. A single wire is a vector of one. */
type Vec = Source[];

const NONE: Source = { kind: "none" };

export interface Context {
  errors: ParseError[];
  makeId: () => string;
  modules: Map<string, ModuleDef>;
  compiled: Map<string, ComponentDefinition | undefined>;
  compiling: Set<string>;
}

type Scope = { kind: "main" } | { kind: "module"; def: ModuleDef };

type Definition =
  | { kind: "fixed"; width: number; line: number }
  | { kind: "assign"; stmt: Extract<Statement, { kind: "assign" }>; index: number; line: number };

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j] ?? 0;
      row[j] = Math.min(above + 1, (row[j - 1] ?? 0) + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length] ?? 0;
}

/** `. Did you mean "x"?` for a name that is close to a known one, or nothing. */
function suggestion(name: string, candidates: Iterable<string>): string {
  if (name.length < 3) return "";
  let best: string | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const gap = distance(name.toLowerCase(), candidate.toLowerCase());
    if (gap < bestDistance) {
      best = candidate;
      bestDistance = gap;
    }
  }
  const limit = name.length <= 4 ? 1 : 2;
  return best && best !== name && bestDistance <= limit ? `. Did you mean "${best}"?` : "";
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export interface BuiltScope {
  nodes: Node<GateNodeProps>[];
  edges: Edge[];
  /** For modules: the nodes that become the component's inputs and outputs, in the order they were declared. */
  inputIds: string[];
  outputIds: string[];
}

/**
 * Builds the circuit a list of statements describes. It works in three steps:
 *
 * 1. Definitions: every name is registered with its width, and statements are only read, not built. This is
 *    why a signal can be used before it is defined, and why `q = nor(r, qn)` can mention `qn` first.
 * 2. Building: expressions become gates. A signal is a list of bits (a "vector"); a gate on a vector makes one
 *    gate per bit. References to names are recorded as pending wires.
 * 3. Wiring: pending wires are resolved to real node handles, following aliases (`b = a`), and constants
 *    get their shared node.
 *
 * A module body is built the same way, with its header's pins as the inputs and outputs.
 */
export function buildScope(ctx: Context, statements: Statement[], scope: Scope): BuiltScope {
  const nodes: Node<GateNodeProps>[] = [];
  const wires: { source: Source; target: string; handle: string }[] = [];
  const signals = new Map<string, Vec>();
  const constants = new Map<boolean, string>();
  const definitions = new Map<string, Definition>();
  const rejected = new WeakSet<NameItem>();
  const inputIds: string[] = [];
  const outputIds: string[] = [];
  let line = 0;

  const fail = (at: number, col: number | undefined, message: string) => {
    ctx.errors.push({ line: at, column: col, message });
  };

  const addNode = (type: string, label: string, extra: Partial<GateNodeProps> = {}) => {
    const id = ctx.makeId();
    nodes.push({ id, type, position: { x: 0, y: 0 }, data: { label, state: false, ...extra } });
    return id;
  };

  const connect = (source: Source, target: string, handle: string) => {
    if (source.kind !== "none") wires.push({ source, target, handle });
  };

  const define = (item: NameItem, definition: Definition, at: number) => {
    const previous = definitions.get(item.name);
    if (previous) {
      fail(at, item.col, `"${item.name}" is already defined on line ${previous.line}`);
      rejected.add(item);
      return;
    }
    definitions.set(item.name, definition);
  };

  const busWidth = (item: NameItem, at: number): number => {
    if (item.width === undefined) return 1;
    if (item.width < MIN_BUS_BITS || item.width > MAX_BUS_BITS) {
      fail(at, item.col, `A bus is ${MIN_BUS_BITS} to ${MAX_BUS_BITS} bits wide, not ${item.width}`);
      return 1;
    }
    return item.width;
  };

  // --- definitions: every name and how wide it is, before anything is built ------------------

  const moduleDef = scope.kind === "module" ? scope.def : undefined;
  const paramWidths = new Map<NameItem, number>();
  for (const param of moduleDef?.params ?? []) {
    const width = busWidth(param, moduleDef?.line ?? 0);
    paramWidths.set(param, width);
    define(param, { kind: "fixed", width, line: moduleDef?.line ?? 0 }, moduleDef?.line ?? 0);
  }

  for (const statement of statements) {
    if (statement.kind === "decl") {
      if (moduleDef) {
        fail(statement.line, undefined, `Declare a module's inputs in its header: module ${moduleDef.name}(a, b)`);
        continue;
      }
      for (const item of statement.items) {
        if (statement.what !== "in" && item.width !== undefined) {
          fail(statement.line, item.col, `Only inputs can be buses, not "${item.name}"`);
        }
        const width = statement.what === "in" ? busWidth(item, statement.line) : 1;
        define(item, { kind: "fixed", width, line: statement.line }, statement.line);
      }
    } else if (statement.kind === "out") {
      if (moduleDef) fail(statement.line, undefined, "List a module's outputs after -> in its header");
    } else {
      if (moduleDef && statement.exposed)
        fail(statement.line, undefined, "List a module's outputs after -> in its header");
      statement.targets.forEach((target, index) => {
        define(target, { kind: "assign", stmt: statement, index, line: statement.line }, statement.line);
      });
    }
  }

  // Widths come before building because a gate's size depends on its inputs: `y = a and b` makes 4 gates when
  // a is 4 bits. A name defined through itself (a latch) has no width of its own to learn, so it is skipped.
  const widthCache = new Map<string, number>();
  const resolving = new Set<string>();

  const signalWidth = (name: string): number | undefined => {
    const cached = widthCache.get(name);
    if (cached !== undefined) return cached;
    const definition = definitions.get(name);
    if (!definition) return undefined;
    if (definition.kind === "fixed") {
      widthCache.set(name, definition.width);
      return definition.width;
    }
    // A signal defined through itself (feedback) has no width to learn from its own definition.
    if (resolving.has(name)) return undefined;
    resolving.add(name);
    const width = shapeOf(definition.stmt.expr)?.[definition.index];
    resolving.delete(name);
    if (width !== undefined) widthCache.set(name, width);
    return width;
  };

  /** Width of each output an expression produces, worked out without building anything. */
  function shapeOf(expr: Expr): number[] | undefined {
    switch (expr.kind) {
      case "ref": {
        if (expr.name === "_") return [1];
        const width = signalWidth(expr.name);
        if (width !== undefined) return [width];
        return definitions.has(expr.name) ? [1] : undefined;
      }
      case "lit":
        return [expr.bits.length];
      case "concat": {
        const widths = expr.parts.map((part) => shapeOf(part)?.[0]);
        return widths.every((width) => width !== undefined)
          ? [widths.reduce<number>((sum, w) => sum + (w ?? 0), 0)]
          : undefined;
      }
      case "index":
        return [expr.hi - expr.lo + 1];
      case "not":
        return shapeOf(expr.arg);
      case "bin":
        return gateShape(expr.op, [expr.left, expr.right]);
      case "call": {
        if (GATES[expr.fn]) return gateShape(expr.fn, expr.args);
        return ctx.modules.get(expr.fn)?.outputs.map((output) => output.width ?? 1);
      }
    }
  }

  function gateShape(fn: string, args: Expr[]): number[] | undefined {
    const spec = GATES[fn];
    if (!spec) return undefined;
    const widths = args
      .filter((_, index) => !spec.scalarInputs.includes(index))
      .map((arg) => shapeOf(arg)?.[0])
      .filter((width): width is number => width !== undefined);
    return Array.from({ length: spec.outputs }, () => Math.max(1, ...widths));
  }

  // --- building ------------------------------------------------------------------------------

  /** A gate that could not be built still yields outputs, so one mistake does not cause a cascade of errors. */
  const noOutputs = (count: number): Vec[] => Array.from({ length: count }, () => [NONE]);

  /**
   * One gate per bit. Narrower inputs are repeated across the width: a single bit applies to every bit of a bus.
   * Scalar pins (a clock, a select) are shared by all the bits. `targets` are the names being assigned, so the
   * gates carry them as labels and a written-back circuit keeps its names.
   */
  function gate(fn: string, args: Vec[], col: number, targets?: string[]): Vec[] {
    const spec = GATES[fn];
    if (!spec) return [[NONE]];

    const chained = CHAINABLE.has(fn) && args.length > spec.inputs;
    if (args.length !== spec.inputs && !chained) {
      fail(line, col, `${fn}() takes ${plural(spec.inputs, "input")}, but ${args.length} given`);
      return noOutputs(spec.outputs);
    }
    if (chained) {
      // and(a, b, c) becomes and(and(a, b), c).
      let result = gate(fn, [args[0] ?? [NONE], args[1] ?? [NONE]], col, args.length === 2 ? targets : undefined);
      for (let index = 2; index < args.length; index++) {
        result = gate(
          fn,
          [result[0] ?? [NONE], args[index] ?? [NONE]],
          col,
          index === args.length - 1 ? targets : undefined,
        );
      }
      return result;
    }

    for (const index of spec.scalarInputs) {
      const arg = args[index];
      if (arg && arg.length !== 1) {
        fail(line, col, `${fn}() needs a single bit for its ${spec.pins[index]}, but got ${plural(arg.length, "bit")}`);
        return noOutputs(spec.outputs);
      }
    }
    const widths = args.filter((_, index) => !spec.scalarInputs.includes(index)).map((arg) => arg.length);
    const width = Math.max(1, ...widths);
    if (widths.some((candidate) => candidate !== 1 && candidate !== width)) {
      fail(line, col, `${fn}() combines signals of different widths (${[...new Set(widths)].join(" and ")} bits)`);
      return noOutputs(spec.outputs);
    }

    const outputs: Vec[] = Array.from({ length: spec.outputs }, () => []);
    for (let bit = 0; bit < width; bit++) {
      const [name] = targets ?? [];
      const label = name ? (width === 1 ? name : `${name}[${width - 1 - bit}]`) : fn.toUpperCase();
      const pinNames = width === 1 && targets && targets.length > 1 ? { pinNames: targets } : {};
      const id = addNode(spec.type, label, pinNames);
      args.forEach((arg, index) => {
        const single = spec.scalarInputs.includes(index) || arg.length === 1;
        connect((single ? arg[0] : arg[bit]) ?? NONE, id, `input-${index}`);
      });
      outputs.forEach((vector, output) => {
        vector.push({ kind: "node", id, handle: `output-${output}` });
      });
    }
    return outputs;
  }

  /** A call to a module: one component node whose pins are the module's inputs and outputs, bus bits included. */
  function instance(name: string, args: Vec[], col: number, targets?: string[]): Vec[] {
    const declaration = ctx.modules.get(name);
    if (!declaration) {
      const known = [...Object.keys(GATES), ...ctx.modules.keys()];
      fail(line, col, `Unknown gate or module "${name}"${suggestion(name, known)}`);
      return [[NONE]];
    }
    const outputWidths = declaration.outputs.map((output) => output.width ?? 1);
    if (ctx.compiling.has(name)) {
      fail(line, col, `Module "${name}" calls itself, which a circuit cannot do`);
      return outputWidths.map((width) => Array.from({ length: width }, () => NONE));
    }
    const definition = compileModule(ctx, name);
    const expected = declaration.params.map((param) => param.width ?? 1);
    if (args.length !== expected.length) {
      fail(line, col, `${name}() takes ${plural(expected.length, "input")}, but ${args.length} given`);
      return outputWidths.map((width) => Array.from({ length: width }, () => NONE));
    }

    const inputs: Source[] = [];
    let valid = true;
    args.forEach((arg, index) => {
      const width = expected[index] ?? 1;
      if (arg.length !== width) {
        valid = false;
        fail(
          line,
          col,
          `${name}() input "${declaration.params[index]?.name}" is ${plural(width, "bit")} wide, but got ${plural(arg.length, "bit")}`,
        );
      } else {
        inputs.push(...arg);
      }
    });

    let offset = 0;
    const shape = outputWidths.map((width) => {
      const start = offset;
      offset += width;
      return { width, start };
    });
    if (!valid || !definition) return shape.map(({ width }) => Array.from({ length: width }, () => NONE));

    const id = addNode("customNode", name, { component: definition, ...(targets ? { pinNames: targets } : {}) });
    inputs.forEach((source, index) => {
      connect(source, id, `input-${index}`);
    });
    return shape.map(({ width, start }) =>
      Array.from({ length: width }, (_, bit): Source => ({ kind: "node", id, handle: `output-${start + bit}` })),
    );
  }

  const one = (expr: Expr): Vec => emit(expr)[0] ?? [NONE];

  function emit(expr: Expr, targets?: string[]): Vec[] {
    switch (expr.kind) {
      case "ref": {
        if (expr.name === "_") return [[NONE]];
        if (!definitions.has(expr.name)) {
          fail(line, expr.col, `Unknown signal "${expr.name}"${suggestion(expr.name, definitions.keys())}`);
          return [[NONE]];
        }
        const width = signalWidth(expr.name) ?? 1;
        return [
          Array.from(
            { length: width },
            (_, index): Source => ({ kind: "name", name: expr.name, index, line, col: expr.col }),
          ),
        ];
      }
      case "lit":
        return [expr.bits.map((value): Source => ({ kind: "const", value }))];
      case "concat":
        return [expr.parts.flatMap((part) => one(part))];
      case "index": {
        const base = one(expr.base);
        if (expr.hi >= base.length) {
          fail(
            line,
            expr.col,
            `Bit ${expr.hi} does not exist: this signal is ${plural(base.length, "bit")} wide, so its bits are ${base.length - 1} to 0`,
          );
          return [[NONE]];
        }
        return [base.slice(base.length - 1 - expr.hi, base.length - expr.lo)];
      }
      case "not":
        return gate("not", [one(expr.arg)], expr.col, targets);
      case "bin":
        return gate(expr.op, [one(expr.left), one(expr.right)], expr.col, targets);
      case "call": {
        const args = expr.args.map((arg) => one(arg));
        return GATES[expr.fn] ? gate(expr.fn, args, expr.col, targets) : instance(expr.fn, args, expr.col, targets);
      }
    }
  }

  const sink = (name: string, vector: Vec, declared: number | undefined, col: number | undefined) => {
    if (declared !== undefined && declared !== vector.length) {
      fail(line, col, `"${name}" is ${plural(vector.length, "bit")} wide, but is declared with ${declared}`);
    }
    if (vector.length === 1) {
      const id = addNode("outputNode", name);
      outputIds.push(id);
      connect(vector[0] ?? NONE, id, "input");
    } else if (vector.length >= MIN_BUS_BITS && vector.length <= MAX_BUS_BITS) {
      const id = addNode("busOutputNode", name, { bits: vector.length });
      outputIds.push(id);
      vector.forEach((source, index) => {
        connect(source, id, `input-${index}`);
      });
    } else {
      fail(
        line,
        col,
        `An output is at most ${MAX_BUS_BITS} bits wide, but "${name}" has ${vector.length}. Pick bits with ${name}[7:0]`,
      );
    }
  };

  const refVector = (name: string, col: number): Vec => one({ kind: "ref", name, col });

  // A module's inputs are created first, in header order. Their order is what a component's pins follow.
  for (const param of moduleDef?.params ?? []) {
    if (rejected.has(param)) continue;
    const width = paramWidths.get(param) ?? 1;
    const id =
      width === 1 ? addNode("toggleNode", param.name) : addNode("busInputNode", param.name, { bits: width, value: 0 });
    inputIds.push(id);
    signals.set(
      param.name,
      Array.from(
        { length: width },
        (_, index): Source => ({ kind: "node", id, handle: width === 1 ? "output" : `output-${index}` }),
      ),
    );
  }

  for (const statement of statements) {
    line = statement.line;

    if (statement.kind === "decl") {
      if (moduleDef) continue;
      for (const item of statement.items) {
        if (rejected.has(item)) continue;
        const width = signalWidth(item.name) ?? 1;
        let id: string;
        if (statement.what === "in") {
          const initial = statement.init;
          if (initial && initial.bits.length !== width) {
            fail(
              line,
              initial.col,
              `The starting value has ${plural(initial.bits.length, "bit")}, but "${item.name}" is ${plural(width, "bit")} wide`,
            );
          }
          const bits = initial && initial.bits.length === width ? initial.bits : [];
          id =
            width === 1
              ? addNode("toggleNode", item.name, { state: bits[0] ?? false })
              : addNode("busInputNode", item.name, {
                  bits: width,
                  value: bitsToValue(bits),
                  state: bits.some(Boolean),
                });
        } else if (statement.what === "clock") {
          id = addNode("clockNode", item.name, { period: statement.period ?? DEFAULT_PERIOD_MS, running: true });
        } else {
          id = addNode(statement.what === "push" ? "pushNode" : "tickNode", item.name);
        }
        signals.set(
          item.name,
          Array.from(
            { length: width },
            (_, index): Source => ({ kind: "node", id, handle: width === 1 ? "output" : `output-${index}` }),
          ),
        );
      }
    } else if (statement.kind === "out") {
      if (moduleDef) continue;
      for (const item of statement.items) sink(item.name, refVector(item.name, item.col), item.width, item.col);
    } else {
      const names = statement.targets.map((target) => target.name);
      const outputs = emit(statement.expr, names);
      if (statement.targets.length > outputs.length) {
        const extra = statement.targets[outputs.length];
        fail(
          line,
          extra?.col,
          `${plural(statement.targets.length, "name")} ${statement.targets.length === 1 ? "is" : "are"} assigned but only ${plural(outputs.length, "output")} ${outputs.length === 1 ? "is" : "are"} produced`,
        );
      }
      statement.targets.forEach((target, index) => {
        const vector = outputs[index];
        if (vector && !rejected.has(target)) signals.set(target.name, vector);
      });
      const { exposed } = statement;
      if (exposed && !moduleDef && !rejected.has(exposed))
        sink(exposed.name, refVector(exposed.name, exposed.col), exposed.width, exposed.col);
    }
  }

  if (moduleDef) {
    line = moduleDef.line;
    for (const output of moduleDef.outputs) {
      if (!definitions.has(output.name)) {
        fail(moduleDef.line, output.col, `Module "${moduleDef.name}" never defines its output "${output.name}"`);
        continue;
      }
      sink(output.name, refVector(output.name, output.col), output.width, output.col);
    }
  }

  // --- wiring --------------------------------------------------------------------------------

  const constantNode = (value: boolean) => {
    const existing = constants.get(value);
    if (existing) return existing;
    const id = addNode("constNode", value ? "1" : "0", { state: value });
    constants.set(value, id);
    return id;
  };

  const locate = (source: Source, seen: Set<string>): { id: string; handle: string } | undefined => {
    switch (source.kind) {
      case "node":
        return { id: source.id, handle: source.handle };
      case "none":
        return undefined;
      case "const":
        return { id: constantNode(source.value), handle: "output" };
      case "name": {
        const key = `${source.name}[${source.index}]`;
        if (seen.has(key)) {
          fail(source.line, source.col, `"${source.name}" is defined in terms of itself`);
          return undefined;
        }
        const next = signals.get(source.name)?.[source.index];
        return next ? locate(next, new Set(seen).add(key)) : undefined;
      }
    }
  };

  const edges: Edge[] = [];
  for (const wire of wires) {
    const from = locate(wire.source, new Set());
    if (from) {
      edges.push({
        id: ctx.makeId(),
        source: from.id,
        sourceHandle: from.handle,
        target: wire.target,
        targetHandle: wire.handle,
      });
    }
  }

  return { nodes, edges, inputIds, outputIds };
}

/** Moves the given nodes into one column, top to bottom in the given order, so terminals keep their declared order. */
function stackInOrder(nodes: Node<GateNodeProps>[], ids: string[]): Node<GateNodeProps>[] {
  const chosen = ids.map((id) => nodes.find((node) => node.id === id)).filter((node) => node !== undefined);
  if (chosen.length === 0) return nodes;
  const x = chosen[0]?.position.x ?? 0;
  let y = Math.min(...chosen.map((node) => node.position.y));
  const placed = new Map<string, { x: number; y: number }>();
  for (const node of chosen) {
    placed.set(node.id, { x, y });
    y += nodeHeight(node) + 40;
  }
  return nodes.map((node) => ({ ...node, position: placed.get(node.id) ?? node.position }));
}

/** Compiles a module into the circuit a custom component is made of. Cached; reports its own errors. */
export function compileModule(ctx: Context, name: string): ComponentDefinition | undefined {
  if (ctx.compiled.has(name)) return ctx.compiled.get(name);
  const declaration = ctx.modules.get(name);
  if (!declaration) return undefined;

  ctx.compiling.add(name);
  const built = buildScope(ctx, declaration.body, { kind: "module", def: declaration });
  ctx.compiling.delete(name);

  // A component's pins follow node positions, so line the terminals up in the order the header lists them.
  const laidOut = layoutCircuit(built.nodes, built.edges);
  const ordered = stackInOrder(stackInOrder(laidOut, built.inputIds), built.outputIds);
  const definition: ComponentDefinition = { name, nodes: ordered, edges: built.edges };
  ctx.compiled.set(name, definition);
  return definition;
}
