import type { GateNodeProps } from "@gately/core/types";
import type { Node } from "@xyflow/react";

type TerminalType =
  | "toggleNode"
  | "pushNode"
  | "outputNode"
  | "busInputNode"
  | "busOutputNode"
  | "clockNode"
  | "tickNode";

const PREFIXES: Partial<Record<TerminalType, string>> = {
  outputNode: "Q",
  busOutputNode: "Q",
  clockNode: "CLK",
  tickNode: "TICK",
};

export function isTerminalType(type: string | undefined): type is TerminalType {
  return (
    type === "toggleNode" ||
    type === "pushNode" ||
    type === "outputNode" ||
    type === "busInputNode" ||
    type === "busOutputNode" ||
    type === "clockNode" ||
    type === "tickNode"
  );
}

/** Toggle, push and bus inputs share the same numbering; existing labels are reserved. */
export function getNextTerminalName(type: TerminalType, nodes: readonly Node<GateNodeProps>[]) {
  const prefix = PREFIXES[type] ?? "I";
  const names = new Set(nodes.map((node) => node.data.label.trim()));
  let index = 1;
  while (names.has(`${prefix}${index}`)) index++;
  return `${prefix}${index}`;
}
