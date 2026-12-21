import type { Edge, Node } from "@xyflow/react";
import { clampBits } from "./bits";
import { getTerminals } from "./terminals";
import type { GateNodeProps } from "./types";

const COLUMN_WIDTH = 240;
const ROW_GAP = 40;
const DEFAULT_HEIGHT = 80;
const GRID = 20;
const SWEEPS = 4;

const snap = (value: number) => Math.round(value / GRID) * GRID;

/** Height of a node on the canvas: buses and components get a row of ports per bit or pin. */
export function nodeHeight(node: Node<GateNodeProps>): number {
  if (node.type === "busInputNode" || node.type === "busOutputNode") return (clampBits(node.data.bits) + 1) * GRID;
  if (node.type === "customNode" && node.data.component) {
    const { inputs, outputs } = getTerminals(node.data.component.nodes);
    return (Math.max(inputs.length, outputs.length, 1) + 1) * GRID;
  }
  return DEFAULT_HEIGHT;
}

/**
 * Lays a circuit out left to right: sources on the left, outputs on the right, every gate one column
 * after the last gate that feeds it. Wires that loop back (feedback) do not push gates further right.
 * Rows within a column are ordered to keep wires short and uncrossed where possible.
 */
export function layoutCircuit(nodes: Node<GateNodeProps>[], edges: Edge[]): Node<GateNodeProps>[] {
  const ids = nodes.map((node) => node.id);
  const known = new Set(ids);
  const wires = edges.filter((edge) => known.has(edge.source) && known.has(edge.target) && edge.source !== edge.target);

  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const wire of wires) {
    outgoing.set(wire.source, [...(outgoing.get(wire.source) ?? []), wire.target]);
    incoming.set(wire.target, [...(incoming.get(wire.target) ?? []), wire.source]);
  }

  // Levels are "longest path from a source", which only exists without loops. Cut each loop at the wire that
  // closes it, then lay the rest out normally; the cut wire is drawn going backwards.
  const backEdges = new Set<string>();
  const state = new Map<string, "active" | "done">();
  const visit = (id: string) => {
    state.set(id, "active");
    for (const next of outgoing.get(id) ?? []) {
      if (state.get(next) === "active") backEdges.add(`${id}>${next}`);
      else if (!state.has(next)) visit(next);
    }
    state.set(id, "done");
  };
  // Start from sources so loops are cut at the wire that returns to them rather than at an arbitrary gate.
  const sources = ids.filter((id) => !incoming.has(id));
  for (const id of [...sources, ...ids]) if (!state.has(id)) visit(id);

  const forward = (from: string, to: string) => !backEdges.has(`${from}>${to}`);
  const level = new Map<string, number>(ids.map((id) => [id, 0]));
  // Longest path; the graph minus back edges is acyclic, so this settles within ids.length rounds.
  for (let round = 0; round < ids.length; round++) {
    let changed = false;
    for (const wire of wires) {
      if (!forward(wire.source, wire.target)) continue;
      const next = (level.get(wire.source) ?? 0) + 1;
      if (next > (level.get(wire.target) ?? 0)) {
        level.set(wire.target, next);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Outputs line up in the last column.
  const isOutput = (node: Node<GateNodeProps>) => node.type === "outputNode" || node.type === "busOutputNode";
  const lastGateLevel = Math.max(0, ...nodes.filter((node) => !isOutput(node)).map((node) => level.get(node.id) ?? 0));
  for (const node of nodes) if (isOutput(node)) level.set(node.id, lastGateLevel + 1);

  const columns = new Map<number, string[]>();
  for (const id of ids) {
    const column = level.get(id) ?? 0;
    columns.set(column, [...(columns.get(column) ?? []), id]);
  }
  const columnNumbers = [...columns.keys()].sort((a, b) => a - b);

  // Row of each node within its column; refined by averaging the rows of its neighbours.
  const row = new Map<string, number>();
  for (const column of columnNumbers) {
    for (const [index, id] of (columns.get(column) ?? []).entries()) row.set(id, index);
  }

  const reorder = (column: number, neighbours: Map<string, string[]>) => {
    const members = columns.get(column) ?? [];
    const score = (id: string) => {
      const rows = (neighbours.get(id) ?? [])
        .filter((other) => level.get(other) !== column)
        .map((other) => row.get(other) ?? 0);
      return rows.length === 0 ? (row.get(id) ?? 0) : rows.reduce((sum, value) => sum + value, 0) / rows.length;
    };
    const sorted = [...members].sort((a, b) => score(a) - score(b) || (row.get(a) ?? 0) - (row.get(b) ?? 0));
    columns.set(column, sorted);
    for (const [index, id] of sorted.entries()) row.set(id, index);
  };
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    for (const column of columnNumbers.slice(1)) reorder(column, incoming);
    for (const column of [...columnNumbers].reverse().slice(1)) reorder(column, outgoing);
  }

  const height = new Map(nodes.map((node) => [node.id, nodeHeight(node)]));
  const columnHeight = (members: string[]) =>
    members.reduce((sum, id) => sum + (height.get(id) ?? DEFAULT_HEIGHT), 0) +
    Math.max(0, members.length - 1) * ROW_GAP;
  const tallest = Math.max(DEFAULT_HEIGHT, ...[...columns.values()].map(columnHeight));
  const position = new Map<string, { x: number; y: number }>();
  for (const column of columnNumbers) {
    const members = columns.get(column) ?? [];
    // Center shorter columns against the tallest one.
    let y = (tallest - columnHeight(members)) / 2;
    for (const id of members) {
      position.set(id, { x: snap(columnNumbers.indexOf(column) * COLUMN_WIDTH), y: snap(y) });
      y += (height.get(id) ?? DEFAULT_HEIGHT) + ROW_GAP;
    }
  }

  return nodes.map((node) => ({ ...node, position: position.get(node.id) ?? node.position }));
}
