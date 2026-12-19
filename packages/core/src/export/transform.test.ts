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
});
