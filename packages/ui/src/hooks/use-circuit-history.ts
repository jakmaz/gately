import type { GateNodeProps } from "@gately/core/types";
import type { Edge, Node } from "@xyflow/react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef } from "react";
import { simulateCircuit } from "./simulator-utils";
import { useSettingsStore } from "./use-settings-store";

const MAX_HISTORY = 100;
const SETTLE_MS = 300;

interface Snapshot {
  signature: string;
  nodes: Node<GateNodeProps>[];
  edges: Edge[];
}

// Selection, toggle states and wire colors are not history: only structure and layout are.
function signatureOf(nodes: Node<GateNodeProps>[], edges: Edge[]) {
  return JSON.stringify([
    nodes.map((node) => [node.id, node.type, node.data.label, node.position.x, node.position.y]),
    edges.map((edge) => [edge.id, edge.source, edge.sourceHandle, edge.target, edge.targetHandle]),
  ]);
}

/**
 * Undo/redo for the circuit. Changes are recorded once they settle, so dragging a gate
 * is a single step. `resetKey` clears the history, for example when another file opens.
 */
export function useCircuitHistory(
  nodes: Node<GateNodeProps>[],
  edges: Edge[],
  setNodes: Dispatch<SetStateAction<Node<GateNodeProps>[]>>,
  setEdges: Dispatch<SetStateAction<Edge[]>>,
  resetKey: string | null,
) {
  const current = useRef<Snapshot | null>(null);
  const past = useRef<Snapshot[]>([]);
  const future = useRef<Snapshot[]>([]);

  const lastKey = useRef(resetKey);

  useEffect(() => {
    const timer = setTimeout(() => {
      const signature = signatureOf(nodes, edges);
      const snapshot = { signature, nodes, edges };
      if (lastKey.current !== resetKey) {
        lastKey.current = resetKey;
        past.current = [];
        future.current = [];
        current.current = null;
      }
      if (!current.current) {
        current.current = snapshot;
        return;
      }
      if (current.current.signature === signature) return;
      past.current = [...past.current, current.current].slice(-MAX_HISTORY);
      future.current = [];
      current.current = snapshot;
    }, SETTLE_MS);

    return () => clearTimeout(timer);
  }, [nodes, edges, resetKey]);

  const restore = useCallback(
    (snapshot: Snapshot) => {
      current.current = snapshot;
      const simulated = simulateCircuit(snapshot.nodes, snapshot.edges, useSettingsStore.getState().settings);
      setNodes(simulated.nodes);
      setEdges(simulated.edges);
    },
    [setEdges, setNodes],
  );

  const undo = useCallback(() => {
    const previous = past.current.at(-1);
    if (!previous || !current.current) return;
    past.current = past.current.slice(0, -1);
    future.current = [...future.current, current.current];
    restore(previous);
  }, [restore]);

  const redo = useCallback(() => {
    const next = future.current.at(-1);
    if (!next || !current.current) return;
    future.current = future.current.slice(0, -1);
    past.current = [...past.current, current.current];
    restore(next);
  }, [restore]);

  return { undo, redo };
}
