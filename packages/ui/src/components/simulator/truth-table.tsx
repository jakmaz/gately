"use client";

import { copyToClipboard, downloadText } from "@gately/core/export";
import { hasFeedback } from "@gately/core/simulator";
import {
  applyInputs,
  columnKey,
  computeRows,
  getActiveRowIndex,
  getTerminals,
  minimizeExpression,
  type TruthRow,
  toCsv,
  toMarkdown,
} from "@gately/core/truth-table";
import type { GateNodeProps } from "@gately/core/types";
import { cn } from "@gately/core/utils";
import { type Edge, type Node, useReactFlow } from "@xyflow/react";
import { Copy, Download, Table2, X } from "lucide-react";
import { useRef, useState } from "react";
import { simulateCircuit } from "../../hooks/simulator-utils";
import { useSettingsStore } from "../../hooks/use-settings-store";
import { Button } from "../ui/button";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { toast } from "../ui/toast";

const MAX_INPUTS = 12;
const MAX_EXPRESSION_INPUTS = 10;
const ROW_HEIGHT = 33;
const VIEWPORT_HEIGHT = 320;
const OVERSCAN = 8;
// Large tables only mount the rows near the scroll position.
const VIRTUALIZE_AFTER = 64;

interface TruthTableProps {
  nodes: Node<GateNodeProps>[];
  edges: Edge[];
}

interface Computed {
  key: string;
  rows: TruthRow[];
  expressions: string[] | null;
}

function Bit({ value, strong }: { value: boolean; strong?: boolean }) {
  return (
    <span
      className={cn(
        "font-mono tabular-nums",
        value ? "text-signal-high" : "text-signal-low",
        strong && "font-semibold",
      )}
    >
      {value ? 1 : 0}
    </span>
  );
}

export function TruthTable({ nodes, edges }: TruthTableProps) {
  const [open, setOpen] = useState(false);
  const [scrollTop, setScrollTop] = useState(0);
  const { getNodes, getEdges, setNodes, setEdges } = useReactFlow<Node<GateNodeProps>, Edge>();
  const cache = useRef<Computed>({ key: "", rows: [], expressions: null });

  const terminals = getTerminals(nodes);
  const { inputs, outputs } = terminals;
  const tooManyInputs = inputs.length > MAX_INPUTS;
  const ready = inputs.length > 0 && outputs.length > 0 && !tooManyInputs;

  // Rows depend on the circuit's structure, not on node positions or current toggle states,
  // so dragging gates around or flipping inputs does not recompute the table.
  let rows: TruthRow[] = [];
  let expressions: string[] | null = null;
  if (open && ready) {
    const key = JSON.stringify([
      inputs.map((column) => [columnKey(column), column.label]),
      outputs.map((column) => [columnKey(column), column.label]),
      nodes.map((node) => [node.id, node.type, node.data.bits]),
      edges.map((edge) => [edge.source, edge.sourceHandle, edge.target, edge.targetHandle]),
    ]);
    if (cache.current.key !== key) {
      const computed = computeRows(nodes, edges, terminals);
      const names = inputs.map((column) => column.label);
      cache.current = {
        key,
        rows: computed,
        expressions:
          inputs.length <= MAX_EXPRESSION_INPUTS
            ? outputs.map((_, index) => minimizeExpression(computed, index, names))
            : null,
      };
    }
    rows = cache.current.rows;
    expressions = cache.current.expressions;
  }

  const sequential = open && ready && hasFeedback(nodes, edges);
  const activeIndex = ready ? getActiveRowIndex(nodes, inputs) : -1;
  const inputLabels = inputs.map((column) => column.label);
  const outputLabels = outputs.map((column) => column.label);

  // Set the circuit's inputs to the values of a table row.
  const applyRow = (row: TruthRow) => {
    const nextNodes = applyInputs(getNodes(), inputs, row.inputs);
    const simulated = simulateCircuit(nextNodes, getEdges(), useSettingsStore.getState().settings);
    setNodes(simulated.nodes);
    setEdges(simulated.edges);
  };

  const copyMarkdown = async () => {
    const copied = await copyToClipboard(toMarkdown(inputLabels, outputLabels, rows));
    toast.add(
      copied
        ? { type: "success", title: "Truth table copied as Markdown" }
        : { type: "error", title: "Failed to copy" },
    );
  };

  const downloadCsv = () => downloadText(toCsv(inputLabels, outputLabels, rows), "truth-table.csv", "text/csv");

  if (!open) {
    return (
      <Button variant="outline" size="sm" className="bg-card shadow-md" onClick={() => setOpen(true)}>
        <Table2 className="h-4 w-4" />
        Truth table
      </Button>
    );
  }

  const virtual = rows.length > VIRTUALIZE_AFTER;
  const start = virtual ? Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN) : 0;
  const end = virtual
    ? Math.min(rows.length, Math.ceil((scrollTop + VIEWPORT_HEIGHT) / ROW_HEIGHT) + OVERSCAN)
    : rows.length;
  const columns = inputs.length + outputs.length;

  return (
    <section
      aria-label="Truth table"
      style={{ width: columns > 6 ? "28rem" : "20rem" }}
      className="flex max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-8rem)] flex-col overflow-y-auto rounded-xl border bg-card shadow-md"
    >
      <div className="flex items-start justify-between gap-2 border-b px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">Truth table</h2>
          <p className="mt-1 text-xs text-muted-foreground">Click a row to set the inputs</p>
        </div>
        <Button variant="ghost" size="sm" className="-mr-2 -mt-1 p-2" onClick={() => setOpen(false)} title="Close">
          <X className="h-4 w-4" />
        </Button>
      </div>

      {ready ? (
        <>
          <div
            className="shrink-0 overflow-y-auto p-2"
            style={{ maxHeight: VIEWPORT_HEIGHT }}
            onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
          >
            <table className="w-full caption-bottom text-sm">
              <TableHeader className="sticky top-0 z-10 bg-card">
                <TableRow>
                  {inputs.map((column) => (
                    <TableHead key={columnKey(column)} className="h-8 px-2 text-center text-xs">
                      {column.label}
                    </TableHead>
                  ))}
                  {outputs.map((column, index) => (
                    <TableHead
                      key={columnKey(column)}
                      className={cn("h-8 px-2 text-center text-xs", index === 0 && "border-l")}
                    >
                      {column.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {start > 0 && (
                  <tr style={{ height: start * ROW_HEIGHT }}>
                    <td colSpan={columns} />
                  </tr>
                )}
                {rows.slice(start, end).map((row, offset) => {
                  const rowIndex = start + offset;
                  const active = rowIndex === activeIndex;
                  return (
                    <TableRow
                      key={rowIndex}
                      aria-current={active ? "true" : undefined}
                      tabIndex={0}
                      title="Set inputs to this row"
                      style={{ height: ROW_HEIGHT }}
                      onClick={() => applyRow(row)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          applyRow(row);
                        }
                      }}
                      className={cn(
                        "cursor-pointer outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                        active && "bg-primary/10 hover:bg-primary/10",
                      )}
                    >
                      {row.inputs.map((value, index) => (
                        <TableCell
                          key={inputs[index] ? columnKey(inputs[index]) : index}
                          className="px-2 py-0 text-center"
                        >
                          <Bit value={value} />
                        </TableCell>
                      ))}
                      {row.outputs.map((value, index) => (
                        <TableCell
                          key={outputs[index] ? columnKey(outputs[index]) : index}
                          className={cn("px-2 py-0 text-center", index === 0 && "border-l")}
                        >
                          <Bit value={value} strong />
                        </TableCell>
                      ))}
                    </TableRow>
                  );
                })}
                {end < rows.length && (
                  <tr style={{ height: (rows.length - end) * ROW_HEIGHT }}>
                    <td colSpan={columns} />
                  </tr>
                )}
              </TableBody>
            </table>
          </div>

          {sequential && (
            <p className="border-t px-4 py-3 text-xs text-muted-foreground">
              This circuit has feedback, so its outputs can depend on past inputs. Rows assume every gate starts at 0.
            </p>
          )}

          <div className="space-y-2 border-t px-4 py-3">
            <h3 className="text-xs font-medium text-muted-foreground">Simplified expression</h3>
            {expressions ? (
              <ul className="space-y-1.5">
                {outputs.map((column, index) => (
                  <li key={columnKey(column)} className="font-mono text-xs leading-relaxed break-words">
                    <span className="text-muted-foreground">{column.label} = </span>
                    {expressions[index]}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">
                Expressions are available for up to {MAX_EXPRESSION_INPUTS} inputs.
              </p>
            )}
          </div>

          <div className="flex gap-2 border-t p-3">
            <Button variant="outline" size="sm" className="flex-1" onClick={copyMarkdown}>
              <Copy className="h-4 w-4" />
              Copy
            </Button>
            <Button variant="outline" size="sm" className="flex-1" onClick={downloadCsv}>
              <Download className="h-4 w-4" />
              CSV
            </Button>
          </div>
        </>
      ) : (
        <p className="px-4 py-6 text-center text-xs text-muted-foreground">
          {tooManyInputs
            ? `Truth tables support up to ${MAX_INPUTS} inputs. This circuit has ${inputs.length}.`
            : "Add at least one input and one output to see the truth table."}
        </p>
      )}
    </section>
  );
}
