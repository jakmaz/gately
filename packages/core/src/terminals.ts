import type { Node } from "@xyflow/react";
import { bitsToValue, clampBits } from "./bits";
import type { GateNodeProps } from "./types";

export const INPUT_NODE_TYPES = new Set(["toggleNode", "pushNode", "busInputNode"]);
export const OUTPUT_NODE_TYPES = new Set(["outputNode", "busOutputNode"]);

/** One column of the table: a whole input or output node, or one bit of a bus node. */
export interface Column {
  nodeId: string;
  label: string;
  /** Position of the bit counted from the most significant one; absent for single-bit nodes. */
  bit?: number;
}

export interface Terminals {
  inputs: Column[];
  outputs: Column[];
}

export const columnKey = (column: Column) => `${column.nodeId}:${column.bit ?? ""}`;

const byPosition = (a: Node<GateNodeProps>, b: Node<GateNodeProps>) =>
  a.position.y - b.position.y || a.position.x - b.position.x;

function columnsOf(nodes: Node<GateNodeProps>[], types: Set<string>): Column[] {
  return nodes
    .filter((node) => types.has(node.type ?? ""))
    .sort(byPosition)
    .flatMap((node) => {
      if (node.type !== "busInputNode" && node.type !== "busOutputNode") {
        return [{ nodeId: node.id, label: node.data.label }];
      }
      const bits = clampBits(node.data.bits);
      return Array.from({ length: bits }, (_, bit) => ({
        nodeId: node.id,
        label: `${node.data.label}[${bits - 1 - bit}]`,
        bit,
      }));
    });
}

/** Inputs and outputs of a circuit, ordered top to bottom, then left to right. Bus nodes get one column per bit. */
export function getTerminals(nodes: Node<GateNodeProps>[]): Terminals {
  return { inputs: columnsOf(nodes, INPUT_NODE_TYPES), outputs: columnsOf(nodes, OUTPUT_NODE_TYPES) };
}

/** Sets the input nodes to the given values, one per input column. */
export function applyInputs(nodes: Node<GateNodeProps>[], inputs: Column[], values: boolean[]): Node<GateNodeProps>[] {
  const single = new Map<string, boolean>();
  const buses = new Map<string, boolean[]>();
  inputs.forEach((column, index) => {
    const value = values[index] ?? false;
    if (column.bit === undefined) single.set(column.nodeId, value);
    else buses.set(column.nodeId, [...(buses.get(column.nodeId) ?? []), value]);
  });

  return nodes.map((node) => {
    const state = single.get(node.id);
    if (state !== undefined) return { ...node, data: { ...node.data, state } };
    const bits = buses.get(node.id);
    if (bits) return { ...node, data: { ...node.data, state: bits.some(Boolean), value: bitsToValue(bits) } };
    return node;
  });
}
