import type { Edge, Node } from "@xyflow/react";

/** A circuit used as a single gate: its toggles and pushes become inputs, its outputs become outputs. */
export interface ComponentDefinition {
  name: string;
  nodes: Node<GateNodeProps>[];
  edges: Edge[];
}

export interface GateNodeProps {
  label: string;
  state: boolean;
  inputs?: boolean[];
  outputs?: boolean[];
  preview?: boolean;
  /** Clock nodes: whether the clock is ticking, and the length of one full cycle in milliseconds. */
  running?: boolean;
  period?: number;
  /** Stored bit of a flip-flop or latch, and the clock level seen at the last evaluation. */
  memory?: { q: boolean; clock?: boolean };
  /** The circuit behind a custom component node. Its gates keep their state between evaluations. */
  component?: ComponentDefinition;
  /** Names given to the outputs of a gate written in the circuit language, so they survive being written back. */
  pinNames?: string[];
  /** Width of a bus input or output node. */
  bits?: number;
  /** Value held by a bus input node, as an unsigned integer. */
  value?: number;
  [key: string]: unknown;
}

export interface LogicGateProps {
  id: string;
  data: GateNodeProps;
  isConnectable: boolean;
}

export interface CircuitData {
  nodes: Node<GateNodeProps>[];
  edges: Edge[];
}
