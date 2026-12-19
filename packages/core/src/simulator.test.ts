import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Edge, Node } from "@xyflow/react";
import { bitsToValue, calculateNodeStates, clampBits, hasFeedback, valueToBits } from "./simulator";
import type { ComponentDefinition, GateNodeProps } from "./types";

const createToggleNode = (id: string, state: boolean): Node<GateNodeProps> => ({
  id,
  type: "toggleNode",
  position: { x: 0, y: 0 },
  data: { label: "Input", state },
});

const createPushNode = (id: string, state: boolean): Node<GateNodeProps> => ({
  id,
  type: "pushNode",
  position: { x: 0, y: 0 },
  data: { label: "Push", state },
});

const createGateNode = (id: string, type: string): Node<GateNodeProps> => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data: { label: "Gate", state: false, inputs: [], outputs: [] },
});

const createOutputNode = (id: string): Node<GateNodeProps> => ({
  id,
  type: "outputNode",
  position: { x: 0, y: 0 },
  data: { label: "Output", state: false },
});

const createEdge = (source: string, target: string, sourceHandle?: string, targetHandle?: string): Edge => ({
  id: `${source}-${target}`,
  source,
  target,
  sourceHandle: sourceHandle ?? null,
  targetHandle: targetHandle ?? null,
});

describe("calculateNodeStates", () => {
  describe("AND gate", () => {
    it("returns false when any input is false", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("in1", true),
        createToggleNode("in2", false),
        createGateNode("and", "andGate"),
      ];
      const edges: Edge[] = [
        createEdge("in1", "and", undefined, "input-0"),
        createEdge("in2", "and", undefined, "input-1"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const andNode = result.find((n) => n.id === "and");
      assert.equal(andNode?.data.state, false);
    });

    it("returns true when all inputs are true", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("in1", true),
        createToggleNode("in2", true),
        createGateNode("and", "andGate"),
      ];
      const edges: Edge[] = [
        createEdge("in1", "and", undefined, "input-0"),
        createEdge("in2", "and", undefined, "input-1"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const andNode = result.find((n) => n.id === "and");
      assert.equal(andNode?.data.state, true);
    });
  });

  describe("OR gate", () => {
    it("returns false when all inputs are false", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("in1", false),
        createToggleNode("in2", false),
        createGateNode("or", "orGate"),
      ];
      const edges: Edge[] = [
        createEdge("in1", "or", undefined, "input-0"),
        createEdge("in2", "or", undefined, "input-1"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const orNode = result.find((n) => n.id === "or");
      assert.equal(orNode?.data.state, false);
    });

    it("returns true when any input is true", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("in1", false),
        createToggleNode("in2", true),
        createGateNode("or", "orGate"),
      ];
      const edges: Edge[] = [
        createEdge("in1", "or", undefined, "input-0"),
        createEdge("in2", "or", undefined, "input-1"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const orNode = result.find((n) => n.id === "or");
      assert.equal(orNode?.data.state, true);
    });
  });

  describe("NOT gate", () => {
    it("returns true when input is false", () => {
      const nodes: Node<GateNodeProps>[] = [createToggleNode("in1", false), createGateNode("not", "notGate")];
      const edges: Edge[] = [createEdge("in1", "not", undefined, "input-0")];

      const result = calculateNodeStates(nodes, edges);
      const notNode = result.find((n) => n.id === "not");
      assert.equal(notNode?.data.state, true);
    });

    it("returns false when input is true", () => {
      const nodes: Node<GateNodeProps>[] = [createToggleNode("in1", true), createGateNode("not", "notGate")];
      const edges: Edge[] = [createEdge("in1", "not", undefined, "input-0")];

      const result = calculateNodeStates(nodes, edges);
      const notNode = result.find((n) => n.id === "not");
      assert.equal(notNode?.data.state, false);
    });
  });

  describe("NAND gate", () => {
    it("returns true when any input is false", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("in1", true),
        createToggleNode("in2", false),
        createGateNode("nand", "nandGate"),
      ];
      const edges: Edge[] = [
        createEdge("in1", "nand", undefined, "input-0"),
        createEdge("in2", "nand", undefined, "input-1"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const nandNode = result.find((n) => n.id === "nand");
      assert.equal(nandNode?.data.state, true);
    });

    it("returns false when all inputs are true", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("in1", true),
        createToggleNode("in2", true),
        createGateNode("nand", "nandGate"),
      ];
      const edges: Edge[] = [
        createEdge("in1", "nand", undefined, "input-0"),
        createEdge("in2", "nand", undefined, "input-1"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const nandNode = result.find((n) => n.id === "nand");
      assert.equal(nandNode?.data.state, false);
    });
  });

  describe("NOR gate", () => {
    it("returns true when all inputs are false", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("in1", false),
        createToggleNode("in2", false),
        createGateNode("nor", "norGate"),
      ];
      const edges: Edge[] = [
        createEdge("in1", "nor", undefined, "input-0"),
        createEdge("in2", "nor", undefined, "input-1"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const norNode = result.find((n) => n.id === "nor");
      assert.equal(norNode?.data.state, true);
    });

    it("returns false when any input is true", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("in1", true),
        createToggleNode("in2", false),
        createGateNode("nor", "norGate"),
      ];
      const edges: Edge[] = [
        createEdge("in1", "nor", undefined, "input-0"),
        createEdge("in2", "nor", undefined, "input-1"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const norNode = result.find((n) => n.id === "nor");
      assert.equal(norNode?.data.state, false);
    });
  });

  describe("XOR gate", () => {
    it("returns false when all inputs are false", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("in1", false),
        createToggleNode("in2", false),
        createGateNode("xor", "xorGate"),
      ];
      const edges: Edge[] = [
        createEdge("in1", "xor", undefined, "input-0"),
        createEdge("in2", "xor", undefined, "input-1"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const xorNode = result.find((n) => n.id === "xor");
      assert.equal(xorNode?.data.state, false);
    });

    it("returns true when exactly one input is true", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("in1", true),
        createToggleNode("in2", false),
        createGateNode("xor", "xorGate"),
      ];
      const edges: Edge[] = [
        createEdge("in1", "xor", undefined, "input-0"),
        createEdge("in2", "xor", undefined, "input-1"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const xorNode = result.find((n) => n.id === "xor");
      assert.equal(xorNode?.data.state, true);
    });

    it("returns false when both inputs are true", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("in1", true),
        createToggleNode("in2", true),
        createGateNode("xor", "xorGate"),
      ];
      const edges: Edge[] = [
        createEdge("in1", "xor", undefined, "input-0"),
        createEdge("in2", "xor", undefined, "input-1"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const xorNode = result.find((n) => n.id === "xor");
      assert.equal(xorNode?.data.state, false);
    });
  });

  describe("XNOR gate", () => {
    it("returns true when all inputs have same parity", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("in1", true),
        createToggleNode("in2", true),
        createGateNode("xnor", "xnorGate"),
      ];
      const edges: Edge[] = [
        createEdge("in1", "xnor", undefined, "input-0"),
        createEdge("in2", "xnor", undefined, "input-1"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const xnorNode = result.find((n) => n.id === "xnor");
      assert.equal(xnorNode?.data.state, true);
    });

    it("returns false when inputs have different parity", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("in1", true),
        createToggleNode("in2", false),
        createGateNode("xnor", "xnorGate"),
      ];
      const edges: Edge[] = [
        createEdge("in1", "xnor", undefined, "input-0"),
        createEdge("in2", "xnor", undefined, "input-1"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const xnorNode = result.find((n) => n.id === "xnor");
      assert.equal(xnorNode?.data.state, false);
    });
  });

  describe("MUX gate", () => {
    it("returns A when selector is false", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("inA", true),
        createToggleNode("inB", false),
        createToggleNode("sel", false),
        createGateNode("mux", "muxGate"),
      ];
      const edges: Edge[] = [
        createEdge("inA", "mux", undefined, "input-0"),
        createEdge("inB", "mux", undefined, "input-1"),
        createEdge("sel", "mux", undefined, "input-2"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const muxNode = result.find((n) => n.id === "mux");
      assert.equal(muxNode?.data.state, true);
    });

    it("returns B when selector is true", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("inA", true),
        createToggleNode("inB", false),
        createToggleNode("sel", true),
        createGateNode("mux", "muxGate"),
      ];
      const edges: Edge[] = [
        createEdge("inA", "mux", undefined, "input-0"),
        createEdge("inB", "mux", undefined, "input-1"),
        createEdge("sel", "mux", undefined, "input-2"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const muxNode = result.find((n) => n.id === "mux");
      assert.equal(muxNode?.data.state, false);
    });
  });

  describe("DMUX gate", () => {
    it("outputs to Y0 when selector is false", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("data", true),
        createToggleNode("sel", false),
        createGateNode("dmux", "dmuxGate"),
      ];
      const edges: Edge[] = [
        createEdge("data", "dmux", undefined, "input-0"),
        createEdge("sel", "dmux", undefined, "input-1"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const dmuxNode = result.find((n) => n.id === "dmux");
      assert.deepEqual(dmuxNode?.data.outputs, [true, false]);
      assert.equal(dmuxNode?.data.state, true);
    });

    it("outputs to Y1 when selector is true", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("data", true),
        createToggleNode("sel", true),
        createGateNode("dmux", "dmuxGate"),
      ];
      const edges: Edge[] = [
        createEdge("data", "dmux", undefined, "input-0"),
        createEdge("sel", "dmux", undefined, "input-1"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const dmuxNode = result.find((n) => n.id === "dmux");
      assert.deepEqual(dmuxNode?.data.outputs, [false, true]);
      assert.equal(dmuxNode?.data.state, true);
    });

    it("propagates a selected output handle", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("data", true),
        createToggleNode("sel", true),
        createGateNode("dmux", "dmuxGate"),
        createOutputNode("out0"),
        createOutputNode("out1"),
      ];
      const edges: Edge[] = [
        createEdge("data", "dmux", undefined, "input-0"),
        createEdge("sel", "dmux", undefined, "input-1"),
        createEdge("dmux", "out0", "output-0", "input-0"),
        createEdge("dmux", "out1", "output-1", "input-0"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const out0 = result.find((n) => n.id === "out0");
      const out1 = result.find((n) => n.id === "out1");
      assert.equal(out0?.data.state, false);
      assert.equal(out1?.data.state, true);
    });
  });

  describe("Push node", () => {
    it("acts as a source node", () => {
      const nodes: Node<GateNodeProps>[] = [createPushNode("push", true), createOutputNode("out")];
      const edges: Edge[] = [createEdge("push", "out", "output", "input-0")];

      const result = calculateNodeStates(nodes, edges);
      const outNode = result.find((n) => n.id === "out");
      assert.equal(outNode?.data.state, true);
    });
  });

  describe("Buffer gate", () => {
    it("returns input value unchanged", () => {
      const nodes: Node<GateNodeProps>[] = [createToggleNode("in1", true), createGateNode("buff", "buffGate")];
      const edges: Edge[] = [createEdge("in1", "buff", undefined, "input-0")];

      const result = calculateNodeStates(nodes, edges);
      const buffNode = result.find((n) => n.id === "buff");
      assert.equal(buffNode?.data.state, true);
    });
  });

  describe("Output node", () => {
    it("propagates input value to output", () => {
      const nodes: Node<GateNodeProps>[] = [createToggleNode("in1", true), createOutputNode("out")];
      const edges: Edge[] = [createEdge("in1", "out", undefined, "input-0")];

      const result = calculateNodeStates(nodes, edges);
      const outNode = result.find((n) => n.id === "out");
      assert.equal(outNode?.data.state, true);
    });
  });

  describe("chained gates", () => {
    it("propagates signal through multiple gates", () => {
      const nodes: Node<GateNodeProps>[] = [
        createToggleNode("in1", true),
        createToggleNode("in2", true),
        createGateNode("and", "andGate"),
        createOutputNode("out"),
      ];
      const edges: Edge[] = [
        createEdge("in1", "and", undefined, "input-0"),
        createEdge("in2", "and", undefined, "input-1"),
        createEdge("and", "out", undefined, "input-0"),
      ];

      const result = calculateNodeStates(nodes, edges);
      const outNode = result.find((n) => n.id === "out");
      assert.equal(outNode?.data.state, true);
    });
  });

  describe("unconnected inputs", () => {
    it("treats missing input handles as false", () => {
      const nodes: Node<GateNodeProps>[] = [createToggleNode("in1", true), createGateNode("and", "andGate")];
      const edges: Edge[] = [createEdge("in1", "and", undefined, "input-0")];

      const result = calculateNodeStates(nodes, edges);
      const andNode = result.find((n) => n.id === "and");
      assert.equal(andNode?.data.state, false);
      assert.deepEqual(andNode?.data.inputs, [true, false]);
    });
  });
});

describe("feedback loops", () => {
  const latch = (set: boolean, reset: boolean) => [
    createToggleNode("set", set),
    createToggleNode("reset", reset),
    createGateNode("q", "norGate"),
    createGateNode("qbar", "norGate"),
    createOutputNode("out"),
  ];
  const latchEdges: Edge[] = [
    createEdge("reset", "q", undefined, "input-0"),
    createEdge("qbar", "q", undefined, "input-1"),
    createEdge("set", "qbar", undefined, "input-0"),
    createEdge("q", "qbar", undefined, "input-1"),
    createEdge("q", "out"),
  ];

  const withInputs = (nodes: Node<GateNodeProps>[], set: boolean, reset: boolean) =>
    nodes.map((node) =>
      node.id === "set"
        ? { ...node, data: { ...node.data, state: set } }
        : node.id === "reset"
          ? { ...node, data: { ...node.data, state: reset } }
          : node,
    );
  const outputOf = (nodes: Node<GateNodeProps>[]) => nodes.find((node) => node.id === "out")?.data.state;

  it("holds state in an SR latch built from two NOR gates", () => {
    let nodes = calculateNodeStates(latch(true, false), latchEdges);
    assert.equal(outputOf(nodes), true, "set");

    nodes = calculateNodeStates(withInputs(nodes, false, false), latchEdges);
    assert.equal(outputOf(nodes), true, "hold after set");

    nodes = calculateNodeStates(withInputs(nodes, false, true), latchEdges);
    assert.equal(outputOf(nodes), false, "reset");

    nodes = calculateNodeStates(withInputs(nodes, false, false), latchEdges);
    assert.equal(outputOf(nodes), false, "hold after reset");

    nodes = calculateNodeStates(withInputs(nodes, true, false), latchEdges);
    assert.equal(outputOf(nodes), true, "set again");
  });

  it("keeps the two latch outputs complementary", () => {
    const nodes = calculateNodeStates(latch(true, false), latchEdges);
    const q = nodes.find((node) => node.id === "q")?.data.state;
    const qbar = nodes.find((node) => node.id === "qbar")?.data.state;
    assert.equal(q, true);
    assert.equal(qbar, false);
  });

  it("terminates for a loop that never settles", () => {
    const nodes = [createGateNode("not", "notGate")];
    const edges = [createEdge("not", "not", undefined, "input-0")];
    const result = calculateNodeStates(nodes, edges);
    assert.equal(result.length, 1);
  });

  it("detects feedback", () => {
    assert.equal(hasFeedback(latch(false, false), latchEdges), true);
    const nodes = [createToggleNode("in", false), createGateNode("not", "notGate")];
    assert.equal(hasFeedback(nodes, [createEdge("in", "not", undefined, "input-0")]), false);
  });
});

describe("multi-input and multi-output gates", () => {
  it("evaluates XNOR3 as an even number of high inputs", () => {
    const evaluate = (a: boolean, b: boolean, c: boolean) => {
      const nodes = [
        createToggleNode("a", a),
        createToggleNode("b", b),
        createToggleNode("c", c),
        createGateNode("g", "xnor3Gate"),
      ];
      const edges = [
        createEdge("a", "g", undefined, "input-0"),
        createEdge("b", "g", undefined, "input-1"),
        createEdge("c", "g", undefined, "input-2"),
      ];
      return calculateNodeStates(nodes, edges).find((node) => node.id === "g")?.data.state;
    };
    assert.equal(evaluate(false, false, false), true);
    assert.equal(evaluate(true, false, false), false);
    assert.equal(evaluate(true, true, false), true);
    assert.equal(evaluate(true, true, true), false);
  });

  it("routes a DMUX to the selected output only", () => {
    const run = (select: boolean) => {
      const nodes = [
        createToggleNode("d", true),
        createToggleNode("s", select),
        createGateNode("g", "dmuxGate"),
        createOutputNode("o0"),
        createOutputNode("o1"),
      ];
      const edges = [
        createEdge("d", "g", undefined, "input-0"),
        createEdge("s", "g", undefined, "input-1"),
        createEdge("g", "o0", "output-0"),
        createEdge("g", "o1", "output-1"),
      ];
      const result = calculateNodeStates(nodes, edges);
      return result.filter((node) => node.id.startsWith("o")).map((node) => node.data.state);
    };
    assert.deepEqual(run(false), [true, false]);
    assert.deepEqual(run(true), [false, true]);
  });

  it("ignores edges that point to missing nodes", () => {
    const nodes = [createGateNode("not", "notGate")];
    const edges = [createEdge("ghost", "not", undefined, "input-0")];
    assert.equal(calculateNodeStates(nodes, edges)[0]?.data.state, true);
  });
});

describe("bus nodes", () => {
  const bus = (id: string, type: string, bits: number, value = 0): Node<GateNodeProps> => ({
    id,
    type,
    position: { x: 0, y: 0 },
    data: { label: id, state: false, bits, value },
  });

  it("splits a bus input into bits, most significant first", () => {
    const nodes = [bus("in", "busInputNode", 4, 0b1010), bus("out", "busOutputNode", 4)];
    const edges = [0, 1, 2, 3].map((bit) => createEdge("in", "out", `output-${bit}`, `input-${bit}`));
    const result = calculateNodeStates(nodes, edges);
    assert.deepEqual(result.find((node) => node.id === "out")?.data.inputs, [true, false, true, false]);
  });

  it("clamps the width and treats unwired bus outputs as zero", () => {
    assert.equal(clampBits(undefined), 4);
    assert.equal(clampBits(1), 2);
    assert.equal(clampBits(99), 8);
    const result = calculateNodeStates([bus("out", "busOutputNode", 3)], []);
    assert.deepEqual(result[0]?.data.inputs, [false, false, false]);
    assert.equal(result[0]?.data.state, false);
  });

  it("converts between values and bits", () => {
    assert.deepEqual(valueToBits(5, 4), [false, true, false, true]);
    assert.equal(bitsToValue([true, false, true, true]), 11);
    for (let value = 0; value < 256; value++) assert.equal(bitsToValue(valueToBits(value, 8)), value);
  });
});

describe("custom components", () => {
  const at = (node: Node<GateNodeProps>, y: number): Node<GateNodeProps> => ({ ...node, position: { x: 0, y } });
  const toggle = (id: string, y: number) => at(createToggleNode(id, false), y);

  const andDefinition: ComponentDefinition = {
    name: "My AND",
    nodes: [toggle("a", 0), toggle("b", 100), at(createGateNode("g", "andGate"), 50), at(createOutputNode("q"), 50)],
    edges: [
      createEdge("a", "g", undefined, "input-0"),
      createEdge("b", "g", undefined, "input-1"),
      createEdge("g", "q"),
    ],
  };

  const halfAdder: ComponentDefinition = {
    name: "Half adder",
    nodes: [
      toggle("a", 0),
      toggle("b", 100),
      at(createGateNode("xor", "xorGate"), 0),
      at(createGateNode("and", "andGate"), 100),
      at(createOutputNode("sum"), 0),
      at(createOutputNode("carry"), 100),
    ],
    edges: [
      createEdge("a", "xor", undefined, "input-0"),
      createEdge("b", "xor", undefined, "input-1"),
      createEdge("a", "and", undefined, "input-0"),
      createEdge("b", "and", undefined, "input-1"),
      createEdge("xor", "sum"),
      createEdge("and", "carry"),
    ],
  };

  const custom = (id: string, component: ComponentDefinition): Node<GateNodeProps> => ({
    id,
    type: "customNode",
    position: { x: 0, y: 0 },
    data: { label: component.name, state: false, component },
  });

  const stateOf = (nodes: Node<GateNodeProps>[], id: string) => nodes.find((node) => node.id === id)?.data.state;

  it("evaluates a component like a gate", () => {
    const run = (a: boolean, b: boolean) => {
      const nodes = [
        createToggleNode("x", a),
        createToggleNode("y", b),
        custom("c", andDefinition),
        createOutputNode("o"),
      ];
      const edges = [
        createEdge("x", "c", undefined, "input-0"),
        createEdge("y", "c", undefined, "input-1"),
        createEdge("c", "o", "output-0"),
      ];
      return stateOf(calculateNodeStates(nodes, edges), "o");
    };
    assert.deepEqual(
      [run(false, false), run(true, false), run(false, true), run(true, true)],
      [false, false, false, true],
    );
  });

  it("exposes every output of a component, ordered by position", () => {
    const run = (a: boolean, b: boolean) => {
      const nodes = [
        createToggleNode("x", a),
        createToggleNode("y", b),
        custom("c", halfAdder),
        createOutputNode("sum"),
        createOutputNode("carry"),
      ];
      const edges = [
        createEdge("x", "c", undefined, "input-0"),
        createEdge("y", "c", undefined, "input-1"),
        createEdge("c", "sum", "output-0"),
        createEdge("c", "carry", "output-1"),
      ];
      const result = calculateNodeStates(nodes, edges);
      return [stateOf(result, "sum"), stateOf(result, "carry")];
    };
    assert.deepEqual(run(true, true), [false, true]);
    assert.deepEqual(run(true, false), [true, false]);
  });

  it("supports components inside components", () => {
    const outer: ComponentDefinition = {
      name: "Wrapped AND",
      nodes: [toggle("a", 0), toggle("b", 100), at(custom("inner", andDefinition), 50), at(createOutputNode("q"), 50)],
      edges: [
        createEdge("a", "inner", undefined, "input-0"),
        createEdge("b", "inner", undefined, "input-1"),
        createEdge("inner", "q", "output-0"),
      ],
    };
    const nodes = [createToggleNode("x", true), createToggleNode("y", true), custom("c", outer), createOutputNode("o")];
    const edges = [
      createEdge("x", "c", undefined, "input-0"),
      createEdge("y", "c", undefined, "input-1"),
      createEdge("c", "o", "output-0"),
    ];
    assert.equal(stateOf(calculateNodeStates(nodes, edges), "o"), true);
  });

  it("keeps the inner state of a latch component between evaluations", () => {
    const latch: ComponentDefinition = {
      name: "SR latch",
      nodes: [
        toggle("set", 0),
        toggle("reset", 100),
        at(createGateNode("q", "norGate"), 0),
        at(createGateNode("qbar", "norGate"), 100),
        at(createOutputNode("out"), 0),
      ],
      edges: [
        createEdge("reset", "q", undefined, "input-0"),
        createEdge("qbar", "q", undefined, "input-1"),
        createEdge("set", "qbar", undefined, "input-0"),
        createEdge("q", "qbar", undefined, "input-1"),
        createEdge("q", "out"),
      ],
    };
    const edges = [
      createEdge("s", "c", undefined, "input-0"),
      createEdge("r", "c", undefined, "input-1"),
      createEdge("c", "o", "output-0"),
    ];
    const withInputs = (nodes: Node<GateNodeProps>[], s: boolean, r: boolean) =>
      nodes.map((node) =>
        node.id === "s" ? createToggleNode("s", s) : node.id === "r" ? createToggleNode("r", r) : node,
      );

    let nodes = calculateNodeStates(
      [createToggleNode("s", true), createToggleNode("r", false), custom("c", latch), createOutputNode("o")],
      edges,
    );
    assert.equal(stateOf(nodes, "o"), true, "set");
    nodes = calculateNodeStates(withInputs(nodes, false, false), edges);
    assert.equal(stateOf(nodes, "o"), true, "hold");
    nodes = calculateNodeStates(withInputs(nodes, false, true), edges);
    assert.equal(stateOf(nodes, "o"), false, "reset");
    nodes = calculateNodeStates(withInputs(nodes, false, false), edges);
    assert.equal(stateOf(nodes, "o"), false, "hold after reset");
  });

  it("does not modify the definition it was given", () => {
    const before = JSON.stringify(andDefinition);
    calculateNodeStates(
      [createToggleNode("x", true), custom("c", andDefinition)],
      [createEdge("x", "c", undefined, "input-0")],
    );
    assert.equal(JSON.stringify(andDefinition), before);
  });

  it("outputs nothing for a component without a definition", () => {
    const broken: Node<GateNodeProps> = {
      id: "c",
      type: "customNode",
      position: { x: 0, y: 0 },
      data: { label: "?", state: false },
    };
    const result = calculateNodeStates([broken], []);
    assert.equal(result[0]?.data.state, false);
  });
});
