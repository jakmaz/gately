import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Edge, Node } from "@xyflow/react";
import {
  applyInputs,
  computeRows,
  getActiveRowIndex,
  getTerminals,
  minimizeExpression,
  type TruthRow,
  toCsv,
  toMarkdown,
} from "./truth-table";
import type { GateNodeProps } from "./types";

const node = (id: string, type: string, label: string, y: number, state = false): Node<GateNodeProps> => ({
  id,
  type,
  position: { x: 0, y },
  data: { label, state },
});

const edge = (source: string, target: string, targetHandle?: string): Edge => ({
  id: `${source}-${target}-${targetHandle ?? ""}`,
  source,
  target,
  targetHandle: targetHandle ?? null,
});

function circuit(gate: string) {
  const nodes = [
    node("a", "toggleNode", "A", 0),
    node("b", "toggleNode", "B", 100),
    node("g", gate, "G", 50),
    node("q", "outputNode", "Q", 50),
  ];
  const edges = [edge("a", "g", "input-0"), edge("b", "g", "input-1"), edge("g", "q")];
  return { nodes, edges, terminals: getTerminals(nodes) };
}

const rowsOf = (gate: string) => {
  const { nodes, edges, terminals } = circuit(gate);
  return computeRows(nodes, edges, terminals);
};

/** Evaluates a sum-of-products string such as "A · ¬B + C" for the given variable values. */
function evaluate(expression: string, values: Record<string, boolean>): boolean {
  if (expression === "0") return false;
  if (expression === "1") return true;
  return expression
    .split(" + ")
    .some((term) =>
      term.split(" · ").every((literal) => (literal.startsWith("¬") ? !values[literal.slice(1)] : values[literal])),
    );
}

describe("getTerminals", () => {
  it("separates inputs from outputs and orders them by position", () => {
    const nodes = [
      node("o", "outputNode", "Q", 0),
      node("p", "pushNode", "P", 200),
      node("t", "toggleNode", "T", 100),
      node("g", "andGate", "G", 50),
    ];
    const { inputs, outputs } = getTerminals(nodes);
    assert.deepEqual(
      inputs.map((column) => column.nodeId),
      ["t", "p"],
    );
    assert.deepEqual(
      outputs.map((column) => column.nodeId),
      ["o"],
    );
  });
});

describe("computeRows", () => {
  it("lists rows in binary order with the first input as the most significant bit", () => {
    const rows = rowsOf("andGate");
    assert.deepEqual(
      rows.map((row) => row.inputs.map(Number).join("")),
      ["00", "01", "10", "11"],
    );
  });

  it("evaluates AND, OR and XOR", () => {
    assert.deepEqual(
      rowsOf("andGate").map((row) => row.outputs[0]),
      [false, false, false, true],
    );
    assert.deepEqual(
      rowsOf("orGate").map((row) => row.outputs[0]),
      [false, true, true, true],
    );
    assert.deepEqual(
      rowsOf("xorGate").map((row) => row.outputs[0]),
      [false, true, true, false],
    );
  });

  it("ignores the current toggle states and does not mutate the nodes", () => {
    const { nodes, edges, terminals } = circuit("andGate");
    const a = nodes[0];
    if (!a) throw new Error("missing node");
    a.data.state = true;
    computeRows(nodes, edges, terminals);
    assert.equal(a.data.state, true);
    assert.equal(nodes[1]?.data.state, false);
  });

  it("supports circuits without inputs by producing a single row", () => {
    const nodes = [node("q", "outputNode", "Q", 0)];
    const rows = computeRows(nodes, [], getTerminals(nodes));
    assert.deepEqual(rows, [{ inputs: [], outputs: [false] }]);
  });
});

describe("getActiveRowIndex", () => {
  it("matches the row for the current input states", () => {
    const nodes = [node("a", "toggleNode", "A", 0, true), node("b", "toggleNode", "B", 1, false)];
    const { inputs } = getTerminals(nodes);
    assert.equal(getActiveRowIndex(nodes, inputs), 2);
    assert.equal(getActiveRowIndex(nodes, []), 0);
  });
});

describe("minimizeExpression", () => {
  const names = ["A", "B"];

  it("minimizes the basic gates", () => {
    assert.equal(minimizeExpression(rowsOf("andGate"), 0, names), "A · B");
    assert.equal(minimizeExpression(rowsOf("orGate"), 0, names), "A + B");
    assert.equal(minimizeExpression(rowsOf("nandGate"), 0, names), "¬A + ¬B");
    assert.equal(minimizeExpression(rowsOf("norGate"), 0, names), "¬A · ¬B");
    assert.equal(minimizeExpression(rowsOf("xorGate"), 0, names), "A · ¬B + ¬A · B");
  });

  it("returns constants for always-false and always-true outputs", () => {
    const rows = (value: boolean): TruthRow[] => [0, 1, 2, 3].map(() => ({ inputs: [], outputs: [value] }));
    assert.equal(minimizeExpression(rows(false), 0, names), "0");
    assert.equal(minimizeExpression(rows(true), 0, names), "1");
  });

  it("is equivalent to the table for every 3-input function", () => {
    const vars = ["A", "B", "C"];
    for (let fn = 0; fn < 256; fn++) {
      const rows: TruthRow[] = Array.from({ length: 8 }, (_, i) => ({
        inputs: vars.map((_, bitIndex) => Boolean((i >> (2 - bitIndex)) & 1)),
        outputs: [Boolean((fn >> i) & 1)],
      }));
      const expression = minimizeExpression(rows, 0, vars);
      for (const row of rows) {
        const values = Object.fromEntries(vars.map((name, i) => [name, row.inputs[i] ?? false]));
        assert.equal(evaluate(expression, values), row.outputs[0], `function ${fn}: ${expression}`);
      }
    }
  });

  it("collapses a don't-care variable", () => {
    const rows: TruthRow[] = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({
      inputs: [Boolean(i & 4), Boolean(i & 2), Boolean(i & 1)],
      outputs: [Boolean(i & 4)],
    }));
    assert.equal(minimizeExpression(rows, 0, ["A", "B", "C"]), "A");
  });
});

describe("export formats", () => {
  const rows = rowsOf("andGate");

  it("builds CSV", () => {
    assert.equal(toCsv(["A", "B"], ["Q"], rows), "A,B,Q\n0,0,0\n0,1,0\n1,0,0\n1,1,1\n");
  });

  it("quotes CSV labels that need it", () => {
    assert.equal(toCsv(['a,"b"'], ["Q"], [{ inputs: [true], outputs: [false] }]), '"a,""b""",Q\n1,0\n');
  });

  it("builds a Markdown table", () => {
    assert.equal(
      toMarkdown(["A", "B"], ["Q"], rows),
      "| A | B | Q |\n| :-: | :-: | :-: |\n| 0 | 0 | 0 |\n| 0 | 1 | 0 |\n| 1 | 0 | 0 |\n| 1 | 1 | 1 |\n",
    );
  });
});

describe("bus nodes", () => {
  const bus = (id: string, type: string, label: string, y: number, bits: number): Node<GateNodeProps> => ({
    id,
    type,
    position: { x: 0, y },
    data: { label, state: false, bits, value: 0 },
  });

  it("expands a bus into one column per bit, most significant first", () => {
    const { inputs, outputs } = getTerminals([
      bus("a", "busInputNode", "A", 0, 3),
      bus("q", "busOutputNode", "Q", 0, 2),
    ]);
    assert.deepEqual(
      inputs.map((column) => column.label),
      ["A[2]", "A[1]", "A[0]"],
    );
    assert.deepEqual(
      outputs.map((column) => column.label),
      ["Q[1]", "Q[0]"],
    );
  });

  it("computes the table of a bus wired through an AND gate", () => {
    const nodes = [
      bus("a", "busInputNode", "A", 0, 2),
      node("g", "andGate", "G", 50),
      node("q", "outputNode", "Q", 50),
    ];
    const edges = [edge("g", "q")].concat([
      { id: "e0", source: "a", target: "g", sourceHandle: "output-0", targetHandle: "input-0" },
      { id: "e1", source: "a", target: "g", sourceHandle: "output-1", targetHandle: "input-1" },
    ]);
    const terminals = getTerminals(nodes);
    const rows = computeRows(nodes, edges, terminals);
    assert.deepEqual(
      rows.map((row) => row.outputs[0]),
      [false, false, false, true],
    );
    assert.equal(minimizeExpression(rows, 0, ["A[1]", "A[0]"]), "A[1] · A[0]");
  });

  it("reads the active row from a bus value", () => {
    const nodes = [{ ...bus("a", "busInputNode", "A", 0, 3), data: { label: "A", state: true, bits: 3, value: 5 } }];
    assert.equal(getActiveRowIndex(nodes, getTerminals(nodes).inputs), 5);
  });

  it("applies row values to a bus as a single number", () => {
    const nodes = [bus("a", "busInputNode", "A", 0, 3)];
    const [updated] = applyInputs(nodes, getTerminals(nodes).inputs, [true, true, false]);
    assert.equal(updated?.data.value, 6);
    assert.equal(updated?.data.state, true);
  });
});
