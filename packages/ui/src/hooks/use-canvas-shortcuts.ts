import type { GateNodeProps } from "@gately/core/types";
import { type Edge, type Node, useReactFlow } from "@xyflow/react";
import { nanoid } from "nanoid";
import { useEffect, useRef } from "react";
import { GRID_SIZE } from "../components/nodes/base/constants";
import { getNextTerminalName, isTerminalType } from "../components/nodes/base/terminal-names";
import { simulateCircuit } from "./simulator-utils";
import { useSettingsStore } from "./use-settings-store";

interface ShortcutActions {
  undo: () => void;
  redo: () => void;
}

interface Clipboard {
  nodes: Node<GateNodeProps>[];
  edges: Edge[];
}

const PASTE_OFFSET = GRID_SIZE * 2;

// Keys typed into fields, or inside dialogs, are never canvas shortcuts.
function isEditable(target: EventTarget | null) {
  return (
    target instanceof Element && target.closest("input, textarea, select, [contenteditable='true'], [role='dialog']")
  );
}

/**
 * Canvas keyboard shortcuts: undo/redo, select all, copy/paste/duplicate and fit view.
 * Deleting with Backspace/Delete is handled by React Flow.
 */
export function useCanvasShortcuts({ undo, redo }: ShortcutActions) {
  const { getNodes, getEdges, setNodes, setEdges, fitView } = useReactFlow<Node<GateNodeProps>, Edge>();
  const clipboard = useRef<Clipboard | null>(null);
  const pastes = useRef(0);

  useEffect(() => {
    const copy = () => {
      const nodes = getNodes().filter((node) => node.selected);
      if (nodes.length === 0) return false;
      const ids = new Set(nodes.map((node) => node.id));
      const edges = getEdges().filter((edge) => ids.has(edge.source) && ids.has(edge.target));
      clipboard.current = { nodes, edges };
      pastes.current = 0;
      return true;
    };

    const paste = () => {
      const source = clipboard.current;
      if (!source) return;
      pastes.current += 1;
      const offset = PASTE_OFFSET * pastes.current;
      const existing = getNodes();
      const idMap = new Map<string, string>();
      const created: Node<GateNodeProps>[] = [];

      for (const node of source.nodes) {
        const id = nanoid();
        idMap.set(node.id, id);
        created.push({
          ...node,
          id,
          selected: true,
          position: { x: node.position.x + offset, y: node.position.y + offset },
          data: {
            ...node.data,
            label: isTerminalType(node.type)
              ? getNextTerminalName(node.type, [...existing, ...created])
              : node.data.label,
          },
        });
      }

      const copiedEdges = source.edges.flatMap((edge) => {
        const from = idMap.get(edge.source);
        const to = idMap.get(edge.target);
        return from && to ? [{ ...edge, id: nanoid(), source: from, target: to, selected: false }] : [];
      });

      const simulated = simulateCircuit(
        [...existing.map((node) => ({ ...node, selected: false })), ...created],
        [...getEdges(), ...copiedEdges],
        useSettingsStore.getState().settings,
      );
      setNodes(simulated.nodes);
      setEdges(simulated.edges);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isEditable(event.target)) return;

      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      if (!mod) {
        if (key === "f" && !event.altKey && !event.shiftKey) {
          event.preventDefault();
          fitView({ padding: 0.1, duration: 400 });
        }
        return;
      }
      if (event.altKey) return;

      if (key === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (key === "y") {
        event.preventDefault();
        redo();
      } else if (key === "a") {
        event.preventDefault();
        setNodes((nodes) => nodes.map((node) => ({ ...node, selected: true })));
      } else if (key === "c") {
        if (copy()) event.preventDefault();
      } else if (key === "v") {
        if (clipboard.current) {
          event.preventDefault();
          paste();
        }
      } else if (key === "d") {
        event.preventDefault();
        if (copy()) paste();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [getNodes, getEdges, setNodes, setEdges, fitView, undo, redo]);
}
