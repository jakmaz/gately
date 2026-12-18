import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Edge, Node } from "@xyflow/react";
import { calculateNodeStates } from "./simulator";
import type { GateNodeProps } from "./types";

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
