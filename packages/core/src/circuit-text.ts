import type { Edge, Node } from "@xyflow/react";
import { layoutCircuit } from "./circuit-layout";
import { buildScope, type Context, compileModule } from "./circuit-text/build";
import { GATES } from "./circuit-text/gates";
import { type ParseError, parseProgram } from "./circuit-text/syntax";
import type { ComponentDefinition, GateNodeProps } from "./types";

export { circuitToText, type DecompileResult } from "./circuit-text/decompile";
export type { ParseError } from "./circuit-text/syntax";

/*
 * A small language for describing circuits as text:
 *
 *   # comments start with # or //
 *   in a, b            toggle inputs          in en = 1        starts on
 *   in x[4]            a 4-bit bus input      in x[4] = 4'd5   starts at 5
 *   push p             push-button input      tick t           single-pulse input
 *   clock clk 2hz      a clock (0.5hz .. 10hz, or a period such as 250ms)
 *
 *   sum   = a xor b            gates as operators: and or xor nand nor xnor not  (also & | ^ ! ~)
 *   q, qn = dff(d, clk)        gates as calls: not buf and or xor nand nor xnor xnor3 mux dmux
 *                              dff tff jkff dlatch
 *   q <= d on clk              a register: a D flip-flop with only its Q output
 *
 *   Constants: 0 1 1'b1 4'b0101 4'd5 4'hF 0b0101 0xF
 *   Buses:     a[2]  a[3:1]  {a, b}  and every gate works on whole buses, bit by bit
 *   Pins:      _ stands for an unconnected pin
 *
 *   module half_adder(a, b) -> (sum, carry)    a reusable component
 *     sum = a xor b
 *     carry = a and b
 *   end
 *
 *   out sum, carry             outputs; `out y = a and b` defines and exposes y in one step
 *
 * Signals can be used before they are defined, so feedback loops are written naturally.
 */

export type ParseResult =
  | {
      ok: true;
      nodes: Node<GateNodeProps>[];
      edges: Edge[];
      /** Every module in the text, compiled, in the order they were written. Each one is a circuit on its own. */
      modules: ComponentDefinition[];
    }
  | { ok: false; errors: ParseError[] };

export interface ParseOptions {
  /** Produces node ids; defaults to n1, n2, ... */
  makeId?: () => string;
}

/** Turns circuit text into nodes and wires, already laid out. Never throws: problems come back as errors. */
export function parseCircuit(text: string, options: ParseOptions = {}): ParseResult {
  let counter = 0;
  const program = parseProgram(text);
  const context: Context = {
    errors: [...program.errors],
    makeId: options.makeId ?? (() => `n${++counter}`),
    modules: new Map(),
    compiled: new Map(),
    compiling: new Set(),
  };

  for (const definition of program.modules) {
    const earlier = context.modules.get(definition.name);
    if (GATES[definition.name.toLowerCase()]) {
      context.errors.push({
        line: definition.line,
        column: definition.col,
        message: `"${definition.name}" is the name of a built-in gate`,
      });
    } else if (earlier) {
      context.errors.push({
        line: definition.line,
        column: definition.col,
        message: `Module "${definition.name}" is already defined on line ${earlier.line}`,
      });
    } else {
      context.modules.set(definition.name, definition);
    }
  }

  const main = buildScope(context, program.statements, { kind: "main" });
  // Modules nobody calls are still checked, so their mistakes do not wait until the day they are used.
  for (const name of context.modules.keys()) compileModule(context, name);

  if (context.errors.length > 0) {
    const errors = [...context.errors].sort((a, b) => a.line - b.line || (a.column ?? 0) - (b.column ?? 0));
    return { ok: false, errors };
  }
  const modules = [...context.modules.keys()].flatMap((name) => {
    const definition = context.compiled.get(name);
    return definition ? [definition] : [];
  });
  return { ok: true, nodes: layoutCircuit(main.nodes, main.edges), edges: main.edges, modules };
}
