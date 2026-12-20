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
    assert.deepEqual(errorsOf("in a\nout y = a and b"), [{ line: 2, message: 'Unknown signal "b"' }]);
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
    assert.match(errorsOf("in a\nout y = frob(a)")[0]?.message ?? "", /Unknown gate "frob"/);
    assert.match(errorsOf("in a\nout y = a @ a")[0]?.message ?? "", /Unexpected character "@"/);
    assert.match(errorsOf("in and")[0]?.message ?? "", /reserved word/);
    assert.match(errorsOf("in a\nout y = a and")[0]?.message ?? "", /ends too soon/);
  });

  it("explains that constants are not supported", () => {
    assert.match(errorsOf("in a\nout y = a and 1")[0]?.message ?? "", /Constants are not supported/);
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

  it("uses the names people gave to gates and falls back to generated ones", () => {
    const nodes: Node<GateNodeProps>[] = [
      { id: "1", type: "toggleNode", position: { x: 0, y: 0 }, data: { label: "Enable", state: false } },
      { id: "2", type: "notGate", position: { x: 100, y: 0 }, data: { label: "NOT", state: false } },
      { id: "3", type: "outputNode", position: { x: 200, y: 0 }, data: { label: "Out 1", state: false } },
    ];
    const edges: Edge[] = [
      { id: "a", source: "1", target: "2", sourceHandle: "output", targetHandle: "input-0" },
      { id: "b", source: "2", target: "3", sourceHandle: "output-0", targetHandle: "input" },
    ];
    const { text } = circuitToText(nodes, edges);
    assert.match(text, /in Enable/);
    assert.match(text, /g1 = not Enable/);
    assert.match(text, /out Out_1 = g1/);
    assert.equal(parseCircuit(text).ok, true);
  });

  it("lists nodes it cannot write", () => {
    const nodes: Node<GateNodeProps>[] = [
      { id: "1", type: "busInputNode", position: { x: 0, y: 0 }, data: { label: "Bus A", state: false, bits: 4 } },
      { id: "2", type: "toggleNode", position: { x: 0, y: 100 }, data: { label: "x", state: false } },
    ];
    const { text, skipped } = circuitToText(nodes, []);
    assert.deepEqual(skipped, ["Bus A"]);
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
