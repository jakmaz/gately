import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Edge, Node } from "@xyflow/react";
import { CIRCUIT_EXAMPLES } from "./circuit-examples";
import { circuitToText, parseCircuit } from "./circuit-text";
import { calculateNodeStates } from "./simulator";
import { computeRows, getTerminals } from "./truth-table";
import type { GateNodeProps } from "./types";

function build(text: string) {
  const result = parseCircuit(text);
  if (!result.ok) throw new Error(result.errors.map((error) => `line ${error.line}: ${error.message}`).join("; "));
  return result;
}

const rowsOf = (nodes: Node<GateNodeProps>[], edges: Edge[]) => computeRows(nodes, edges, getTerminals(nodes));

interface Behavior {
  inputs: Record<string, boolean>;
  outputs: Record<string, boolean>;
}

/** Every row of the circuit's truth table, keyed by signal name so column order does not matter. */
function behavior(text: string): Behavior[] {
  const { nodes, edges } = build(text);
  const { inputs, outputs } = getTerminals(nodes);
  return rowsOf(nodes, edges).map((row) => ({
    inputs: Object.fromEntries(inputs.map((column, index) => [column.label, row.inputs[index] ?? false])),
    outputs: Object.fromEntries(outputs.map((column, index) => [column.label, row.outputs[index] ?? false])),
  }));
}

/** Asserts that output `y` equals `expected` for every input combination. */
function assertFunction(text: string, expected: (inputs: Record<string, boolean>) => boolean, output = "y") {
  const rows = behavior(text);
  assert.ok(rows.length > 0, text);
  for (const row of rows)
    assert.equal(row.outputs[output], expected(row.inputs), `${text} with ${JSON.stringify(row.inputs)}`);
}

const errorsOf = (text: string) => {
  const result = parseCircuit(text);
  return result.ok ? [] : result.errors;
};

describe("parseCircuit", () => {
  it("builds a half adder", () => {
    const { nodes, edges } = build(`
      # half adder
      in a, b
      sum = a xor b
      carry = a and b
      out sum, carry
    `);
    assert.deepEqual(nodes.map((node) => node.type).sort(), [
      "andGate",
      "outputNode",
      "outputNode",
      "toggleNode",
      "toggleNode",
      "xorGate",
    ]);
    assert.equal(edges.length, 6);
    for (const { inputs, outputs } of behavior("in a, b\nsum = a xor b\ncarry = a and b\nout sum, carry")) {
      assert.equal(outputs.sum, inputs.a !== inputs.b);
      assert.equal(outputs.carry, inputs.a && inputs.b);
    }
  });

  it("names gates and outputs after their signals", () => {
    const { nodes } = build("in a, b\nsum = a xor b\nout sum");
    assert.deepEqual(nodes.map((node) => node.data.label).sort(), ["a", "b", "sum", "sum"]);
  });

  it("gives and binding tighter than xor, and xor tighter than or", () => {
    assertFunction("in a, b, c\nout y = a or b and c", ({ a, b, c }) => a || (b && c));
    assertFunction("in a, b, c\nout y = a and b xor c", ({ a, b, c }) => (a && b) !== c);
    assertFunction("in a, b, c\nout y = a xor b or c", ({ a, b, c }) => a !== b || c);
    assertFunction("in a, b\nout y = not a and b", ({ a, b }) => !a && b);
  });

  it("accepts symbols, parentheses and keywords in any case", () => {
    assertFunction("IN a, b\nOUT y = !(a & b) | (a ^ b)", ({ a, b }) => !(a && b) || a !== b);
  });

  it("supports nand, nor and xnor as operators", () => {
    assertFunction("in a, b\nout y = a nand b", ({ a, b }) => !(a && b));
    assertFunction("in a, b\nout y = a nor b", ({ a, b }) => !(a || b));
    assertFunction("in a, b\nout y = a xnor b", ({ a, b }) => a === b);
  });

  it("chains calls with more than two inputs", () => {
    assertFunction("in a, b, c\nout y = and(a, b, c)", ({ a, b, c }) => a && b && c);
    assertFunction("in a, b, c\nout y = xor(a, b, c)", ({ a, b, c }) => (Number(a) + Number(b) + Number(c)) % 2 === 1);
    assertFunction("in a, b, c, d\nout y = or(a, b, c, d)", ({ a, b, c, d }) => a || b || c || d);
  });

  it("builds multiplexers and multi-output gates", () => {
    assertFunction("in a, b, s\nout y = mux(a, b, s)", ({ a, b, s }) => (s ? b : a));
    const rows = behavior("in d, s\ny0, y1 = dmux(d, s)\nout y0, y1");
    for (const { inputs, outputs } of rows) {
      assert.equal(outputs.y0, inputs.d && !inputs.s);
      assert.equal(outputs.y1, inputs.d && inputs.s);
    }
  });

  it("writes feedback naturally with signals used before they are defined", () => {
    const { nodes, edges } = build(`
      in s, r
      q  = nor(r, qn)
      qn = nor(s, q)
      out q
    `);
    const settle = (current: Node<GateNodeProps>[], values: Record<string, boolean>) =>
      calculateNodeStates(
        current.map((node) =>
          node.data.label in values
            ? { ...node, data: { ...node.data, state: values[node.data.label] ?? false } }
            : node,
        ),
        edges,
      );
    const q = (current: Node<GateNodeProps>[]) => current.find((node) => node.type === "outputNode")?.data.state;

    let state = settle(nodes, { s: true });
    assert.equal(q(state), true, "set");
    state = settle(state, { s: false });
    assert.equal(q(state), true, "hold");
    state = settle(state, { r: true });
    assert.equal(q(state), false, "reset");
    state = settle(state, { r: false });
    assert.equal(q(state), false, "hold after reset");
  });

  it("builds flip-flops with both outputs", () => {
    const { nodes, edges } = build("in d\nclock clk\nq, qn = dff(d, clk)\nout q, qn");
    assert.ok(nodes.some((node) => node.type === "dffGate"));
    const handles = edges.filter((edge) => edge.targetHandle === "input").map((edge) => edge.sourceHandle);
    assert.deepEqual(handles.sort(), ["output-0", "output-1"]);
  });

  it("reads clock rates and the other source kinds", () => {
    const { nodes } = build("clock a 2hz\nclock b 250ms\nclock c\npush p\ntick t");
    const period = (label: string) => nodes.find((node) => node.data.label === label)?.data.period;
    assert.equal(period("a"), 500);
    assert.equal(period("b"), 250);
    assert.equal(period("c"), 1000);
    assert.deepEqual(
      nodes
        .filter((node) => node.type === "pushNode" || node.type === "tickNode")
        .map((node) => node.type)
        .sort(),
      ["pushNode", "tickNode"],
    );
  });

  it("leaves pins connected to _ unconnected", () => {
    const { edges } = build("in a\nclock clk\nq, qn = dff(_, clk)\nout q");
    assert.equal(edges.filter((edge) => edge.targetHandle === "input-0").length, 0);
  });

  it("lets a name alias another signal", () => {
    assertFunction("in a\nb = a\nout y = not b", ({ a }) => !a);
  });

  it("ignores comments, blank lines and Windows line endings", () => {
    assertFunction("# one\r\n\r\nin a // inline\r\nout y = not a\r\n", ({ a }) => !a);
  });
});

describe("parseCircuit errors", () => {
  it("reports unknown signals with their line", () => {
    const [error] = errorsOf("in a\nout y = a and b");
    assert.equal(error?.line, 2);
    assert.equal(error?.message, 'Unknown signal "b"');
    assert.equal(error?.column, 15);
  });

  it("reports duplicate definitions", () => {
    const [error] = errorsOf("in a\nin a");
    assert.equal(error?.line, 2);
    assert.match(error?.message ?? "", /already defined on line 1/);
  });

  it("checks how many inputs a gate takes", () => {
    const [error] = errorsOf("in a\nout y = mux(a, a)");
    assert.match(error?.message ?? "", /mux\(\) takes 3 inputs, but 2 given/);
  });

  it("rejects unknown gates, characters and reserved words", () => {
    assert.match(errorsOf("in a\nout y = frob(a)")[0]?.message ?? "", /Unknown gate or module "frob"/);
    assert.match(errorsOf("in a\nout y = a @ a")[0]?.message ?? "", /Unexpected character "@"/);
    assert.match(errorsOf("in and")[0]?.message ?? "", /reserved word/);
    assert.match(errorsOf("in a\nout y = a and")[0]?.message ?? "", /ends too soon/);
  });

  it("rejects bad clock rates", () => {
    assert.match(errorsOf("clock c fast")[0]?.message ?? "", /not a clock rate/);
    assert.match(errorsOf("clock c 1ms")[0]?.message ?? "", /between 50 ms and 10 s/);
  });

  it("rejects assigning more names than a gate has outputs", () => {
    assert.match(
      errorsOf("in a, b\nx, y = a and b")[0]?.message ?? "",
      /2 names are assigned but only 1 output is produced/,
    );
  });

  it("rejects a signal that is defined in terms of itself", () => {
    assert.match(errorsOf("a = b\nb = a\nout a")[0]?.message ?? "", /defined in terms of itself/);
  });

  it("collects every error instead of stopping at the first", () => {
    const errors = errorsOf("in a\nx = a and b\ny = a or c\nz = ?");
    assert.deepEqual(
      errors.map((error) => error.line),
      [2, 3, 4],
    );
  });

  it("accepts an empty program", () => {
    const result = parseCircuit("  \n# nothing here\n");
    assert.equal(result.ok, true);
  });
});

describe("layout", () => {
  it("puts inputs on the left, outputs on the right and never overlaps nodes", () => {
    const { nodes } = build("in a, b, c\nx = a and b\ny = x or c\nout y");
    const x = (label: string, type?: string) =>
      nodes.find((node) => node.data.label === label && (type === undefined || node.type === type))?.position.x ??
      Number.NaN;
    assert.ok(x("a") < x("x"));
    assert.ok(x("x") < x("y", "orGate"));
    assert.ok(x("y", "orGate") < x("y", "outputNode"));
    const places = new Set(nodes.map((node) => `${node.position.x},${node.position.y}`));
    assert.equal(places.size, nodes.length);
  });

  it("lays out circuits with feedback without hanging or overlapping", () => {
    const { nodes } = build("in s, r\nq = nor(r, qn)\nqn = nor(s, q)\nout q");
    const places = new Set(nodes.map((node) => `${node.position.x},${node.position.y}`));
    assert.equal(places.size, nodes.length);
  });

  it("snaps positions to the grid", () => {
    const { nodes } = build("in a, b, c, d\nx = a and b\ny = c and d\nz = x or y\nout z");
    assert.ok(nodes.every((node) => node.position.x % 20 === 0 && node.position.y % 20 === 0));
  });
});

describe("circuitToText", () => {
  const roundTrip = (text: string) => {
    const first = build(text);
    const written = circuitToText(first.nodes, first.edges);
    const second = build(written.text);
    return { first, second, written };
  };

  it("writes a circuit that behaves the same when read back", () => {
    for (const text of [
      "in a, b\nsum = a xor b\ncarry = a and b\nout sum, carry",
      "in a, b, c\nout y = a and b or not c",
      "in a, b, s\nout y = mux(a, b, s)",
      "in d, s\ny0, y1 = dmux(d, s)\nout y0, y1",
    ]) {
      const { first, second } = roundTrip(text);
      assert.deepEqual(rowsOf(second.nodes, second.edges), rowsOf(first.nodes, first.edges), text);
    }
  });

  it("is stable after the first round trip", () => {
    const text = "in a, b\nclock clk 500ms\nq, qn = dff(a, clk)\nx = q xor b\nout x, qn";
    const once = circuitToText(build(text).nodes, build(text).edges).text;
    const twice = circuitToText(build(once).nodes, build(once).edges).text;
    assert.equal(twice, once);
  });

  it("keeps clock speed, sequential gates and unconnected pins", () => {
    const text = "in a\nclock clk 250ms\nq, qn = dff(a, _)\nout q";
    const { second } = roundTrip(text);
    assert.equal(second.nodes.find((node) => node.type === "clockNode")?.data.period, 250);
    assert.ok(second.nodes.some((node) => node.type === "dffGate"));
    assert.equal(second.edges.filter((edge) => edge.targetHandle === "input-1").length, 0);
  });

  it("names a gate after the output it feeds, and falls back to generated names elsewhere", () => {
    const nodes: Node<GateNodeProps>[] = [
      { id: "1", type: "toggleNode", position: { x: 0, y: 0 }, data: { label: "Enable", state: false } },
      { id: "2", type: "notGate", position: { x: 100, y: 0 }, data: { label: "NOT", state: false } },
      { id: "3", type: "notGate", position: { x: 200, y: 0 }, data: { label: "NOT", state: false } },
      { id: "4", type: "outputNode", position: { x: 300, y: 0 }, data: { label: "Out 1", state: false } },
    ];
    const edges: Edge[] = [
      { id: "a", source: "1", target: "2", sourceHandle: "output", targetHandle: "input-0" },
      { id: "b", source: "2", target: "3", sourceHandle: "output-0", targetHandle: "input-0" },
      { id: "c", source: "3", target: "4", sourceHandle: "output-0", targetHandle: "input" },
    ];
    const { text } = circuitToText(nodes, edges);
    assert.match(text, /in Enable/);
    assert.match(text, /g1 = not Enable/);
    assert.match(text, /Out_1 = not g1/);
    assert.match(text, /out Out_1/);
    assert.equal(parseCircuit(text).ok, true);
  });

  it("lists nodes it cannot write", () => {
    const nodes: Node<GateNodeProps>[] = [
      { id: "1", type: "mysteryNode", position: { x: 0, y: 0 }, data: { label: "Mystery", state: false } },
      { id: "2", type: "toggleNode", position: { x: 0, y: 100 }, data: { label: "x", state: false } },
    ];
    const { text, skipped } = circuitToText(nodes, []);
    assert.deepEqual(skipped, ["Mystery"]);
    assert.equal(text, "in x\n");
  });

  it("writes an empty circuit as empty text", () => {
    assert.equal(circuitToText([], []).text, "");
  });
});

describe("examples", () => {
  const withInputs = (nodes: Node<GateNodeProps>[], values: Record<string, boolean>) =>
    nodes.map((node) =>
      node.data.label in values ? { ...node, data: { ...node.data, state: values[node.data.label] ?? false } } : node,
    );
  const out = (nodes: Node<GateNodeProps>[], label: string) =>
    nodes.find((node) => node.type === "outputNode" && node.data.label === label)?.data.state;
  const example = (name: string) => {
    const found = CIRCUIT_EXAMPLES.find((candidate) => candidate.name === name);
    if (!found) throw new Error(`no example named ${name}`);
    return build(found.code);
  };
  /** One full clock cycle: the clock goes high, then low. */
  const cycle = (nodes: Node<GateNodeProps>[], edges: Edge[], clock: string, inputs: Record<string, boolean> = {}) => {
    const high = calculateNodeStates(withInputs(nodes, { ...inputs, [clock]: true }), edges);
    return calculateNodeStates(withInputs(high, { ...inputs, [clock]: false }), edges);
  };

  it("all compile without errors", () => {
    for (const { name, code } of CIRCUIT_EXAMPLES) {
      const result = parseCircuit(code);
      assert.equal(result.ok, true, `${name}: ${result.ok ? "" : result.errors[0]?.message}`);
    }
  });

  it("have unique names", () => {
    const names = CIRCUIT_EXAMPLES.map((candidate) => candidate.name);
    assert.equal(new Set(names).size, names.length);
  });

  it("divide by 2 flips Q on every clock cycle", () => {
    const { nodes, edges } = example("Divide by 2");
    let state = calculateNodeStates(nodes, edges);
    const seen: (boolean | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      state = cycle(state, edges, "clk");
      seen.push(out(state, "q"));
    }
    assert.deepEqual(seen, [true, false, true, false]);
  });

  it("the 2-bit counter counts 1, 2, 3, 0", () => {
    const { nodes, edges } = example("2-bit counter");
    let state = calculateNodeStates(nodes, edges);
    const counts: number[] = [];
    for (let i = 0; i < 4; i++) {
      state = cycle(state, edges, "clk");
      counts.push(Number(out(state, "b1")) * 2 + Number(out(state, "b0")));
    }
    assert.deepEqual(counts, [1, 2, 3, 0]);
  });

  it("the shift register moves data one stage per cycle", () => {
    const { nodes, edges } = example("Shift register");
    let state = calculateNodeStates(withInputs(nodes, { d: true }), edges);
    const stages: string[] = [];
    for (let i = 0; i < 3; i++) {
      state = cycle(state, edges, "clk", { d: true });
      stages.push(["a", "b", "c"].map((label) => Number(out(state, label))).join(""));
    }
    assert.deepEqual(stages, ["100", "110", "111"]);
  });

  it("the SR latch remembers", () => {
    const { nodes, edges } = example("SR latch");
    let state = calculateNodeStates(withInputs(nodes, { s: true }), edges);
    assert.equal(out(state, "q"), true);
    state = calculateNodeStates(withInputs(state, { s: false }), edges);
    assert.equal(out(state, "q"), true);
    state = calculateNodeStates(withInputs(state, { r: true }), edges);
    assert.equal(out(state, "q"), false);
  });
});

/** Value of the bus or signal called `name` in a row, read from its per-bit labels such as a[3]. */
const read = (values: Record<string, boolean>, name: string) => {
  const bits = Object.keys(values)
    .map((label) => new RegExp(`^${name}\\[(\\d+)\\]$`).exec(label))
    .filter((match) => match !== null)
    .map((match) => Number(match[1]));
  if (bits.length === 0) return Number(values[name]);
  return bits.reduce((sum, bit) => sum + (values[`${name}[${bit}]`] ? 2 ** bit : 0), 0);
};

const assertRows = (text: string, expected: (inputs: (name: string) => number) => Record<string, number>) => {
  const rows = behavior(text);
  assert.ok(rows.length > 0, text);
  for (const row of rows) {
    const want = expected((name) => read(row.inputs, name));
    for (const [name, value] of Object.entries(want)) {
      assert.equal(read(row.outputs, name), value, `${text} with ${JSON.stringify(row.inputs)}`);
    }
  }
};

describe("constants", () => {
  it("ties a pin to 1 or 0", () => {
    assertFunction("in a\nout y = a and 1", ({ a }) => a);
    assertFunction("in a\nout y = a or 0", ({ a }) => a);
    assertFunction("in a\nout y = a and 0", () => false);
    assertFunction("in a\nout y = a or 1", () => true);
  });

  it("shares one node per constant value", () => {
    const { nodes } = build("in a, b, c\nx = a and 1\ny = b and 1\nz = c and 1\nout x, y, z");
    assert.equal(nodes.filter((node) => node.type === "constNode").length, 1);
  });

  it("reads Verilog-style and prefixed literals", () => {
    assertRows("out y = 4'd5", () => ({ y: 5 }));
    assertRows("out y = 4'b0101", () => ({ y: 5 }));
    assertRows("out y = 4'hA", () => ({ y: 10 }));
    assertRows("out y = 3'o7", () => ({ y: 7 }));
    assertRows("out y = 0b0110", () => ({ y: 6 }));
    assertRows("out y = 0xB", () => ({ y: 11 }));
    assertRows("out y = 8'hFF", () => ({ y: 255 }));
    assertRows("out y = 1'b1", () => ({ y: 1 }));
  });

  it("rejects numbers without a width and values that do not fit", () => {
    assert.match(errorsOf("in a\nout y = a and 5")[0]?.message ?? "", /Write the width of "5"/);
    assert.match(errorsOf("out y = 4'd16")[0]?.message ?? "", /does not fit in 4 bits/);
    assert.match(errorsOf("out y = 4'b0102")[0]?.message ?? "", /not a base-2 digit/);
    assert.match(errorsOf("out y = 40'd1")[0]?.message ?? "", /between 1 and 32 bits/);
    assert.match(errorsOf("out y = 12ab")[0]?.message ?? "", /not a valid number/);
  });

  it("gives inputs a starting value", () => {
    const { nodes } = build("in en = 1\nin a\nin x[4] = 4'd9");
    const input = (label: string) => nodes.find((node) => node.data.label === label);
    assert.equal(input("en")?.data.state, true);
    assert.equal(input("a")?.data.state, false);
    assert.equal(input("x")?.data.value, 9);
    assert.equal(input("x")?.data.bits, 4);
  });
});

describe("buses", () => {
  it("declares bus inputs and outputs", () => {
    const { nodes } = build("in a[4]\nout a");
    assert.equal(nodes.find((node) => node.type === "busInputNode")?.data.bits, 4);
    assert.equal(nodes.find((node) => node.type === "busOutputNode")?.data.bits, 4);
  });

  it("applies gates bit by bit across whole buses", () => {
    assertRows("in a[3], b[3]\nout y = a and b", (input) => ({ y: input("a") & input("b") }));
    assertRows("in a[3], b[3]\nout y = a xor b", (input) => ({ y: input("a") ^ input("b") }));
    assertRows("in a[3]\nout y = not a", (input) => ({ y: ~input("a") & 7 }));
  });

  it("spreads a single bit across a bus", () => {
    assertRows("in a[3], s\nout y = a and s", (input) => ({ y: input("s") ? input("a") : 0 }));
  });

  it("picks bits and ranges counting from the least significant bit", () => {
    assertRows("in a[4]\nout y = a[2]", (input) => ({ y: (input("a") >> 2) & 1 }));
    assertRows("in a[4]\nout y = a[3:2]", (input) => ({ y: (input("a") >> 2) & 3 }));
    assertRows("in a[4]\nout y = a[2:2]", (input) => ({ y: (input("a") >> 2) & 1 }));
  });

  it("joins signals with braces, most significant first", () => {
    assertRows("in a[4]\nout y = {a[1:0], a[3:2]}", (input) => ({ y: ((input("a") & 3) << 2) | (input("a") >> 2) }));
    assertRows("in a, b\nout y = {a, b}", (input) => ({ y: input("a") * 2 + input("b") }));
    assertRows("in a[2]\nout y = {a, 2'b10}", (input) => ({ y: input("a") * 4 + 2 }));
  });

  it("multiplexes whole buses with a single select", () => {
    assertRows("in a[2], b[2], s\nout y = mux(a, b, s)", (input) => ({ y: input("s") ? input("b") : input("a") }));
  });

  it("registers a whole bus with one clock", () => {
    const { nodes, edges } = build("in d[4]\nclock clk\nq <= d on clk\nout q");
    assert.equal(nodes.filter((node) => node.type === "dffGate").length, 4);
    const setBus = (current: Node<GateNodeProps>[], value: number, clock: boolean) =>
      current.map((node) =>
        node.data.label === "d"
          ? { ...node, data: { ...node.data, value } }
          : node.data.label === "clk"
            ? { ...node, data: { ...node.data, state: clock } }
            : node,
      );
    let state = calculateNodeStates(setBus(nodes, 5, false), edges);
    state = calculateNodeStates(setBus(state, 5, true), edges);
    const out = state.find((node) => node.type === "busOutputNode");
    assert.deepEqual(out?.data.inputs, [false, true, false, true]);
  });

  it("rejects mismatched widths and out-of-range bits", () => {
    assert.match(errorsOf("in a[4], b[2]\nout y = a and b")[0]?.message ?? "", /different widths \(4 and 2 bits\)/);
    assert.match(errorsOf("in a[4]\nout y = a[4]")[0]?.message ?? "", /Bit 4 does not exist/);
    assert.match(errorsOf("in a[4]\nout y = a[1:3]")[0]?.message ?? "", /counts down/);
    assert.match(errorsOf("in a[1]")[0]?.message ?? "", /2 to 8 bits/);
    assert.match(errorsOf("in a[9]")[0]?.message ?? "", /2 to 8 bits/);
    assert.match(errorsOf("in a[8], b[2]\nout y = {a, b}")[0]?.message ?? "", /at most 8 bits wide/);
    assert.match(errorsOf("in a[4]\nout y[2] = a")[0]?.message ?? "", /4 bits wide, but is declared with 2/);
    assert.match(errorsOf("in a[4], s\nout y = mux(a, a, a)")[0]?.message ?? "", /single bit for its select/);
    assert.match(errorsOf("push p[4]")[0]?.message ?? "", /Only inputs can be buses/);
  });

  it("reports a starting value of the wrong width", () => {
    assert.match(errorsOf("in a[4] = 2'd1")[0]?.message ?? "", /starting value has 2 bits/);
  });
});

describe("modules", () => {
  const halfAdder = `module half_adder(a, b) -> (sum, carry)
  sum = a xor b
  carry = a and b
end
`;

  it("turns a module into a component you can call", () => {
    const text = `${halfAdder}in x, y\ns, c = half_adder(x, y)\nout s, c`;
    const { nodes } = build(text);
    const part = nodes.find((node) => node.type === "customNode");
    assert.equal(part?.data.label, "half_adder");
    assert.equal(part?.data.component?.name, "half_adder");
    assertRows(text, (input) => ({ s: input("x") ^ input("y"), c: input("x") & input("y") }));
  });

  it("keeps the pins in the order the header lists them", () => {
    // The layout may put b above a inside the module; the pins must still follow the header.
    const text = `module pick(a, b, c) -> (x, y)
  x = not c
  y = a and b
end
in p, q, r
u, v = pick(p, q, r)
out u, v`;
    assertRows(text, (input) => ({ u: input("r") ? 0 : 1, v: input("p") & input("q") }));
  });

  it("supports buses in a module's header", () => {
    const text = `module invert(a[4]) -> (y[4])
  y = not a
end
in x[4]
out r = invert(x)`;
    assertRows(text, (input) => ({ r: ~input("x") & 15 }));
  });

  it("calls modules from other modules", () => {
    const text = `${halfAdder}
module full_adder(a, b, cin) -> (sum, cout)
  s1, c1 = half_adder(a, b)
  sum, c2 = half_adder(s1, cin)
  cout = c1 or c2
end
in a, b, cin
s, c = full_adder(a, b, cin)
out s, c`;
    assertRows(text, (input) => {
      const total = input("a") + input("b") + input("cin");
      return { s: total & 1, c: total >> 1 };
    });
  });

  it("builds a 4-bit adder out of full adders", () => {
    const text = `${halfAdder}
module full_adder(a, b, cin) -> (sum, cout)
  s1, c1 = half_adder(a, b)
  sum, c2 = half_adder(s1, cin)
  cout = c1 or c2
end
in a[4], b[4]
s0, c0 = full_adder(a[0], b[0], 0)
s1, c1 = full_adder(a[1], b[1], c0)
s2, c2 = full_adder(a[2], b[2], c1)
s3, c3 = full_adder(a[3], b[3], c2)
out sum = {s3, s2, s1, s0}
out carry = c3`;
    assertRows(text, (input) => {
      const total = input("a") + input("b");
      return { sum: total & 15, carry: total >> 4 };
    });
  });

  it("lets a module be used before it is defined", () => {
    const text = `in x, y\ns, c = half_adder(x, y)\nout s, c\n${halfAdder}`;
    assertRows(text, (input) => ({ s: input("x") ^ input("y"), c: input("x") & input("y") }));
  });

  it("builds sequential modules whose state lives inside", () => {
    const text = `module toggler(clk) -> (q)
  q, qn = dff(qn, clk)
end
clock c 2hz
out y = toggler(c)`;
    const { nodes, edges } = build(text);
    let state = calculateNodeStates(nodes, edges);
    const seen: (boolean | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      const high = calculateNodeStates(
        state.map((node) => (node.type === "clockNode" ? { ...node, data: { ...node.data, state: true } } : node)),
        edges,
      );
      state = calculateNodeStates(
        high.map((node) => (node.type === "clockNode" ? { ...node, data: { ...node.data, state: false } } : node)),
        edges,
      );
      seen.push(state.find((node) => node.type === "outputNode")?.data.state);
    }
    assert.deepEqual(seen, [true, false, true, false]);
  });

  it("validates modules nobody calls", () => {
    assert.match(errorsOf("module m(a) -> (y)\n  y = a and nope\nend")[0]?.message ?? "", /Unknown signal "nope"/);
  });

  it("reports module mistakes", () => {
    const messages = (text: string) => errorsOf(text).map((error) => error.message);
    assert.match(messages("module m(a) -> (y)\n  z = a\nend")[0] ?? "", /never defines its output "y"/);
    assert.match(messages("module m(a)\n  y = a\n")[0] ?? "", /missing its end line/);
    assert.match(messages("end")[0] ?? "", /closes a module, but none is open/);
    assert.match(messages("module a()\nmodule b()\nend")[0] ?? "", /cannot be nested/);
    assert.match(messages("module and(a) -> (y)\n  y = a\nend")[0] ?? "", /reserved word/);
    assert.match(messages("module not(a) -> (y)\n  y = a\nend")[0] ?? "", /reserved word/);
    assert.match(messages("module mux(a) -> (y)\n  y = a\nend")[0] ?? "", /built-in gate/);
    assert.match(
      messages("module m(a) -> (y)\n  y = a\nend\nmodule m(a) -> (y)\n  y = a\nend")[0] ?? "",
      /already defined on line 1/,
    );
    assert.match(
      messages("module m(a) -> (y)\n  in b\n  y = a\nend")[0] ?? "",
      /Declare a module's inputs in its header/,
    );
    assert.match(messages("module m(a) -> (y)\n  y = a\n  out y\nend")[0] ?? "", /after -> in its header/);
    assert.match(messages("module m(a) -> (y)\n  y = m(a)\nend")[0] ?? "", /calls itself/);
    assert.match(
      messages("module a(x) -> (y)\n  y = b(x)\nend\nmodule b(x) -> (y)\n  y = a(x)\nend")[0] ?? "",
      /calls itself/,
    );
  });

  it("checks the arguments of a call", () => {
    const base = `${halfAdder}in a, b, c\nin w[4]\n`;
    assert.match(
      errorsOf(`${base}s, k = half_adder(a)\nout s`)[0]?.message ?? "",
      /half_adder\(\) takes 2 inputs, but 1 given/,
    );
    assert.match(
      errorsOf(`${base}s, k = half_adder(a, w)\nout s`)[0]?.message ?? "",
      /input "b" is 1 bit wide, but got 4 bits/,
    );
    assert.match(
      errorsOf(`${base}s, k, z = half_adder(a, b)\nout s`)[0]?.message ?? "",
      /3 names are assigned but only 2 outputs are produced/,
    );
  });

  it("keeps errors inside a module on their own lines", () => {
    const errors = errorsOf("in a\nmodule m(x) -> (y)\n  y = x and zzz\nend\nout y = m(a)");
    assert.equal(errors[0]?.line, 3);
  });
});

describe("error messages", () => {
  it("suggests a close name", () => {
    assert.match(errorsOf("in carry\nout y = not carri")[0]?.message ?? "", /Did you mean "carry"\?/);
    assert.match(errorsOf("in a\nout y = nandd(a, a)")[0]?.message ?? "", /Did you mean "nand"\?/);
    assert.doesNotMatch(errorsOf("in a\nout y = not zzzzzz")[0]?.message ?? "", /Did you mean/);
  });

  it("points at the column of the problem", () => {
    assert.equal(errorsOf("in a\nout y = a @ a")[0]?.column, 11);
    assert.equal(errorsOf("in and")[0]?.column, 4);
    assert.equal(errorsOf("in a\nout y = a and")[0]?.column, 14);
  });

  it("explains register assignments", () => {
    assert.match(errorsOf("in d\nq <= d")[0]?.message ?? "", /write "q <= d on clk"/);
    assert.match(errorsOf("in d, e\nclock c\nq, r <= d on c")[0]?.message ?? "", /single signal/);
  });

  it("rejects clocks and other sources with widths or values they cannot have", () => {
    assert.match(errorsOf("in a, b = 1")[0]?.message ?? "", /single input/);
    assert.match(errorsOf("in a = b")[0]?.message ?? "", /starting value must be a number/);
  });
});

describe("registers", () => {
  it("writes a flip-flop as q <= d on clk", () => {
    const { nodes, edges } = build("in d\nclock clk\nq <= d on clk\nout q");
    assert.ok(nodes.some((node) => node.type === "dffGate"));
    assert.equal(edges.filter((edge) => edge.sourceHandle === "output-1").length, 0);
  });

  it("takes any expression as data and as clock", () => {
    const { nodes } = build("in a, b\nclock clk\nq <= a and b on clk\nout q");
    assert.ok(nodes.some((node) => node.type === "andGate"));
  });
});

describe("decompiling the extended language", () => {
  const cases: Record<string, string> = {
    constants: "in a\nout y = a and 1",
    "bus gates": "in a[4], b[4]\nout y = a and b",
    "bus bits": "in a[4]\nout y = {a[0], a[1], a[2], a[3]}",
    "starting values": "in en = 1\nin a\nin x[4] = 4'd9\nout y = x and en",
    "a register": "in d[2]\nclock clk 250ms\nq <= d on clk\nout q",
    "a module": `module half_adder(a, b) -> (sum, carry)
  sum = a xor b
  carry = a and b
end
in x, y
s, c = half_adder(x, y)
out s, c`,
    "a bus module": `module invert(a[4]) -> (y[4])
  y = not a
end
in x[4]
out r = invert(x)`,
    "nested modules": `module half_adder(a, b) -> (sum, carry)
  sum = a xor b
  carry = a and b
end
module full_adder(a, b, cin) -> (sum, cout)
  s1, c1 = half_adder(a, b)
  sum, c2 = half_adder(s1, cin)
  cout = c1 or c2
end
in a, b, cin
s, c = full_adder(a, b, cin)
out s, c`,
  };

  for (const [name, text] of Object.entries(cases)) {
    it(`reads back ${name} unchanged in behavior`, () => {
      const first = build(text);
      const written = circuitToText(first.nodes, first.edges);
      assert.deepEqual(written.skipped, [], name);
      const second = build(written.text);
      // Same function of the same inputs, whatever the layout decided.
      const key = (rows: ReturnType<typeof behavior>) => JSON.stringify(rows.map((row) => [row.inputs, row.outputs]));
      assert.equal(key(behavior(written.text)), key(behavior(text)), `${name}\n${written.text}`);
      assert.equal(second.nodes.length > 0, true);
    });

    it(`writes ${name} the same way a second time`, () => {
      const first = build(text);
      const once = circuitToText(first.nodes, first.edges).text;
      const again = build(once);
      assert.equal(circuitToText(again.nodes, again.edges).text, once);
    });
  }

  it("writes a component once, however many times it is used", () => {
    const text = `module inv(a) -> (y)
  y = not a
end
in a, b
x = inv(a)
z = inv(b)
out x, z`;
    const { nodes, edges } = build(text);
    const written = circuitToText(nodes, edges).text;
    assert.equal(written.match(/^module /gm)?.length, 1);
    assert.equal(written.match(/= inv\(/g)?.length, 2);
  });

  it("writes components made on the canvas as modules", () => {
    const inner = build("in a, b\nsum = a xor b\nout sum");
    const part: Node<GateNodeProps> = {
      id: "p",
      type: "customNode",
      position: { x: 100, y: 0 },
      data: {
        label: "My parts",
        state: false,
        component: { name: "My parts", nodes: inner.nodes, edges: inner.edges },
      },
    };
    const nodes: Node<GateNodeProps>[] = [
      { id: "x", type: "toggleNode", position: { x: 0, y: 0 }, data: { label: "x", state: false } },
      { id: "y", type: "toggleNode", position: { x: 0, y: 100 }, data: { label: "y", state: false } },
      part,
      { id: "q", type: "outputNode", position: { x: 300, y: 0 }, data: { label: "q", state: false } },
    ];
    const edges: Edge[] = [
      { id: "1", source: "x", target: "p", sourceHandle: "output", targetHandle: "input-0" },
      { id: "2", source: "y", target: "p", sourceHandle: "output", targetHandle: "input-1" },
      { id: "3", source: "p", target: "q", sourceHandle: "output-0", targetHandle: "input" },
    ];
    const { text, skipped } = circuitToText(nodes, edges);
    assert.deepEqual(skipped, []);
    assert.match(text, /^module My_parts\(a, b\) -> \(sum\)/m);
    assertFunction(text, ({ x, y }) => x !== y, "q");
  });

  it("keeps the names given to extra outputs", () => {
    const { nodes, edges } = build("in d\nclock clk\nq, qn = dff(d, clk)\nout q, qn");
    const text = circuitToText(nodes, edges).text;
    assert.match(text, /q, qn = dff\(d, clk\)/);
  });

  it("skips a clock inside a component and says so", () => {
    const part: Node<GateNodeProps> = {
      id: "p",
      type: "customNode",
      position: { x: 0, y: 0 },
      data: {
        label: "Ticker",
        state: false,
        component: {
          name: "Ticker",
          nodes: [
            {
              id: "c",
              type: "clockNode",
              position: { x: 0, y: 0 },
              data: { label: "CLK1", state: false, period: 500 },
            },
            { id: "i", type: "toggleNode", position: { x: 0, y: 100 }, data: { label: "i", state: false } },
            { id: "o", type: "outputNode", position: { x: 200, y: 0 }, data: { label: "o", state: false } },
          ],
          edges: [{ id: "e", source: "i", target: "o", sourceHandle: "output", targetHandle: "input" }],
        },
      },
    };
    const { skipped } = circuitToText([part], []);
    assert.deepEqual(skipped, ["CLK1"]);
  });
});

describe("examples using modules and buses", () => {
  const find = (name: string) => {
    const found = CIRCUIT_EXAMPLES.find((candidate) => candidate.name === name);
    if (!found) throw new Error(`no example named ${name}`);
    return found.code;
  };

  it("the full adder adds three bits", () => {
    assertRows(find("Full adder"), (input) => {
      const total = input("a") + input("b") + input("cin");
      return { s: total & 1, c: total >> 1 };
    });
  });

  it("the 4-bit adder adds every pair of 4-bit numbers", () => {
    assertRows(find("4-bit adder"), (input) => {
      const total = input("a") + input("b");
      return { sum: total & 15, carry: total >> 4 };
    });
  });

  it("the 4-bit register copies d on the clock edge", () => {
    const { nodes, edges } = build(find("4-bit register"));
    const drive = (current: Node<GateNodeProps>[], value: number, clock: boolean) =>
      current.map((node) =>
        node.data.label === "d"
          ? { ...node, data: { ...node.data, value } }
          : node.data.label === "clk"
            ? { ...node, data: { ...node.data, state: clock } }
            : node,
      );
    let state = calculateNodeStates(drive(nodes, 0, false), edges);
    state = calculateNodeStates(drive(state, 11, false), edges);
    const q = () =>
      state
        .find((node) => node.type === "busOutputNode")
        ?.data.inputs?.map(Number)
        .join("");
    assert.equal(q(), "0000", "nothing happens without a clock edge");
    state = calculateNodeStates(drive(state, 11, true), edges);
    assert.equal(q(), "1011");
  });
});

describe("modules as circuits of their own", () => {
  const text = `module half_adder(a, b) -> (sum, carry)
  sum = a xor b
  carry = a and b
end
module inv(x) -> (y)
  y = not x
end
in p, q
s, c = half_adder(p, q)
out s, c`;

  it("returns every module, compiled, in the order written", () => {
    const result = build(text);
    assert.deepEqual(
      result.modules.map((definition) => definition.name),
      ["half_adder", "inv"],
    );
  });

  it("returns modules nobody calls", () => {
    const { modules } = build("module spare(a) -> (y)\n  y = a\nend");
    assert.deepEqual(
      modules.map((definition) => definition.name),
      ["spare"],
    );
  });

  it("returns no modules for a circuit without any", () => {
    assert.deepEqual(build("in a\nout y = not a").modules, []);
  });

  it("gives each module its inputs and outputs as an ordinary circuit", () => {
    const half = build(text).modules.find((definition) => definition.name === "half_adder");
    assert.ok(half);
    const terminals = getTerminals(half.nodes);
    assert.deepEqual(
      terminals.inputs.map((column) => column.label),
      ["a", "b"],
    );
    assert.deepEqual(
      terminals.outputs.map((column) => column.label),
      ["sum", "carry"],
    );
    // As a standalone circuit it behaves like the module: columns are a, b | sum, carry.
    const rows = computeRows(half.nodes, half.edges, terminals).map((row) =>
      [...row.inputs, ...row.outputs].map(Number).join(""),
    );
    assert.deepEqual(rows, ["0000", "0110", "1010", "1101"]);
  });

  it("keeps a module's header order even when the layout would reorder it", () => {
    const { modules } = build("module m(a, b, c) -> (x, y)\n  x = not c\n  y = a and b\nend");
    const terminals = getTerminals(modules[0]?.nodes ?? []);
    assert.deepEqual(
      terminals.inputs.map((column) => column.label),
      ["a", "b", "c"],
    );
    assert.deepEqual(
      terminals.outputs.map((column) => column.label),
      ["x", "y"],
    );
  });
});
