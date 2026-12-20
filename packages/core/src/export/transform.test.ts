import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Edge, Node } from "@xyflow/react";
import type { GateNodeProps } from "../types";
import { transformFromPortable, transformToPortable } from "./transform";

describe("circuit transform", () => {
  it("round-trips nodes, wires and bus configuration", () => {
    const nodes: Node<GateNodeProps>[] = [
      { id: "a", type: "busInputNode", position: { x: 1, y: 2 }, data: { label: "A", state: true, bits: 4, value: 9 } },
      { id: "b", type: "toggleNode", position: { x: 3, y: 4 }, data: { label: "B", state: false } },
    ];
    const edges: Edge[] = [{ id: "e", source: "a", target: "b", sourceHandle: "output-0", targetHandle: "input" }];

    const portable = transformToPortable(nodes, edges, { name: "test" });
    const restored = transformFromPortable(JSON.parse(JSON.stringify(portable)));

    assert.equal(restored.nodes[0]?.data.bits, 4);
    assert.equal(restored.nodes[0]?.data.value, 9);
    assert.equal(restored.nodes[1]?.data.bits, undefined);
    assert.deepEqual(restored.edges[0], {
      id: "e",
      source: "a",
      target: "b",
      sourceHandle: "output-0",
      targetHandle: "input",
    });
  });

  it("round-trips a custom component with its circuit", () => {
    const inner: Node<GateNodeProps>[] = [
      { id: "i", type: "toggleNode", position: { x: 0, y: 0 }, data: { label: "I1", state: false } },
    ];
    const nodes: Node<GateNodeProps>[] = [
      {
        id: "c",
        type: "customNode",
        position: { x: 0, y: 0 },
        data: { label: "Part", state: false, component: { name: "Part", nodes: inner, edges: [] } },
      },
    ];

    const restored = transformFromPortable(JSON.parse(JSON.stringify(transformToPortable(nodes, [], { name: "t" }))));
    assert.equal(restored.nodes[0]?.data.component?.name, "Part");
    assert.equal(restored.nodes[0]?.data.component?.nodes[0]?.id, "i");
  });

  it("ignores a malformed component", () => {
    const portable = transformToPortable([], [], { name: "t" });
    portable.circuit.nodes.push({
      id: "c",
      type: "customNode",
      position: { x: 0, y: 0 },
      label: "Bad",
      configuration: { customProperties: { component: { name: 5 } } },
    });
    assert.equal(transformFromPortable(portable).nodes[0]?.data.component, undefined);
  });

  it("round-trips a clock's speed and whether it is running", () => {
    const nodes: Node<GateNodeProps>[] = [
      {
        id: "c",
        type: "clockNode",
        position: { x: 0, y: 0 },
        data: { label: "CLK1", state: false, period: 500, running: false },
      },
      { id: "t", type: "toggleNode", position: { x: 0, y: 0 }, data: { label: "I1", state: false } },
    ];
    const restored = transformFromPortable(JSON.parse(JSON.stringify(transformToPortable(nodes, [], { name: "t" }))));
    assert.equal(restored.nodes[0]?.data.period, 500);
    assert.equal(restored.nodes[0]?.data.running, false);
    assert.equal(restored.nodes[1]?.data.period, undefined);
  });
});
