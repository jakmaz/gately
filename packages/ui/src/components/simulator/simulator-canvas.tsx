import type { GateNodeProps } from "@gately/core/types";
import {
  Background,
  type Edge,
  MiniMap,
  type Node,
  Panel,
  ReactFlow,
  useEdgesState,
  useNodesState,
} from "@xyflow/react";
import { LoaderCircle } from "lucide-react";
import { useEffect, useRef } from "react";
import { simulateCircuit } from "../../hooks/simulator-utils";
import { useCanvasShortcuts } from "../../hooks/use-canvas-shortcuts";
import { useCircuitHistory } from "../../hooks/use-circuit-history";
import { useFileSystem } from "../../hooks/use-file-system";
import { useHasMounted } from "../../hooks/use-has-mounted";
import { useSettingsStore } from "../../hooks/use-settings-store";
import { useSimulatorLogic } from "../../hooks/use-simulator-logic";
import { nodeTypes } from "../../node-types";
import { GRID_SIZE } from "../nodes/base/constants";
import { CodePanel } from "./code-panel";
import { Toolbar } from "./toolbar";
import { TruthTable } from "./truth-table";

const SAVE_DEBOUNCE_MS = 1000;
const MAX_SAVE_WAIT_MS = 3000;

export function SimulatorCanvas() {
  const hasMounted = useHasMounted();
  const { settings } = useSettingsStore();
  const { currentFileId, updateFileContent, ready, getCurrentFile } = useFileSystem();

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<GateNodeProps>>([]);
  const [edges, setEdges, _onEdgesChange] = useEdgesState<Edge>([]);
  const { undo, redo } = useCircuitHistory(nodes, edges, setNodes, setEdges, currentFileId);
  useCanvasShortcuts({ undo, redo });
  const { onConnectEdge, onAddGate, onEdgesChangeWithSimulation, onDrop, onDragOver } = useSimulatorLogic(
    setNodes,
    setEdges,
  );

  // Auto-save after a second of inactivity. A running clock changes the circuit constantly, so the
  // wait is capped: a save is forced once the last one is MAX_SAVE_WAIT_MS old.
  const lastSave = useRef(Date.now());
  useEffect(() => {
    if (currentFileId && (nodes.length > 0 || edges.length > 0)) {
      const wait = Math.min(SAVE_DEBOUNCE_MS, Math.max(0, lastSave.current + MAX_SAVE_WAIT_MS - Date.now()));
      const saveTimeout = setTimeout(() => {
        lastSave.current = Date.now();
        updateFileContent(currentFileId, { nodes, edges });
      }, wait);

      return () => clearTimeout(saveTimeout);
    }
  }, [nodes, edges, currentFileId, updateFileContent]);

  useEffect(() => {
    if (!ready) return;
    const currentFile = getCurrentFile();
    console.debug("Loading file", currentFileId);

    if (currentFile?.data) {
      const simulated = simulateCircuit(
        currentFile.data.nodes,
        currentFile.data.edges,
        useSettingsStore.getState().settings,
      );
      setNodes(simulated.nodes);
      setEdges(simulated.edges);
    } else {
      setNodes([]);
      setEdges([]);
    }
  }, [currentFileId, ready, getCurrentFile, setEdges, setNodes]);

  if (!hasMounted) {
    return (
      <div className="flex items-center justify-center w-full h-full text-xl text-muted-foreground">
        <LoaderCircle className="animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex-1 h-full">
      <ReactFlow<Node<GateNodeProps>, Edge>
        className="bg-background"
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChangeWithSimulation}
        onConnect={onConnectEdge}
        onDrop={onDrop}
        onDragOver={onDragOver}
        snapToGrid={settings.snapToGrid}
        snapGrid={[GRID_SIZE, GRID_SIZE]}
        nodeTypes={nodeTypes}
        deleteKeyCode={["Backspace", "Delete"]}
        fitView
      >
        <Panel position="top-left">
          <Toolbar onAddGate={onAddGate} />
        </Panel>
        <Panel position="bottom-center">
          <CodePanel
            onReplace={(nextNodes, nextEdges) => {
              setNodes(nextNodes);
              setEdges(nextEdges);
            }}
          />
        </Panel>
        <Panel position="top-right">
          <TruthTable nodes={nodes} edges={edges} />
        </Panel>
        {settings.showMinimap && <MiniMap className="bg-card" />}
        {settings.showGrid && <Background gap={GRID_SIZE} size={1} color="var(--border)" />}
      </ReactFlow>
    </div>
  );
}
