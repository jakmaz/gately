"use client";

import { calculateNodeStates } from "@gately/core/simulator";
import type { GateNodeProps } from "@gately/core/types";
import { cn } from "@gately/core/utils";
import type { Edge, Node } from "@xyflow/react";
import { Table2, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "../ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

const MAX_INPUTS = 8;
const INPUT_TYPES = new Set(["toggleNode", "pushNode"]);

interface TruthTableProps {
  nodes: Node<GateNodeProps>[];
  edges: Edge[];
}

interface TruthRow {
  inputs: boolean[];
  outputs: boolean[];
}

const byPosition = (a: Node<GateNodeProps>, b: Node<GateNodeProps>) =>
  a.position.y - b.position.y || a.position.x - b.position.x;

function buildRows(
  nodes: Node<GateNodeProps>[],
  edges: Edge[],
  inputs: Node<GateNodeProps>[],
  outputs: Node<GateNodeProps>[],
): TruthRow[] {
  const total = 2 ** inputs.length;
  const rows: TruthRow[] = [];

  for (let i = 0; i < total; i++) {
    // The first input is the most significant bit, so rows count up in binary.
    const values = inputs.map((_, index) => Boolean((i >> (inputs.length - 1 - index)) & 1));
    const overrides = new Map(inputs.map((node, index) => [node.id, values[index]]));
    const testNodes = nodes.map((node) => {
      const override = overrides.get(node.id);
      return override === undefined ? node : { ...node, data: { ...node.data, state: override } };
    });
    const calculated = new Map(calculateNodeStates(testNodes, edges).map((node) => [node.id, node.data.state]));

    rows.push({ inputs: values, outputs: outputs.map((node) => calculated.get(node.id) ?? false) });
  }

  return rows;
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
  const cache = useRef<{ key: string; rows: TruthRow[] }>({ key: "", rows: [] });

  const inputs = nodes.filter((node) => INPUT_TYPES.has(node.type ?? "")).sort(byPosition);
  const outputs = nodes.filter((node) => node.type === "outputNode").sort(byPosition);
  const tooManyInputs = inputs.length > MAX_INPUTS;
  const ready = inputs.length > 0 && outputs.length > 0 && !tooManyInputs;

  // Rows depend on the circuit's structure, not on node positions or current toggle states,
  // so dragging gates around or flipping inputs does not recompute the table.
  let rows: TruthRow[] = [];
  if (open && ready) {
    const key = JSON.stringify([
      inputs.map((node) => node.id),
      outputs.map((node) => node.id),
      nodes.map((node) => [node.id, node.type]),
      edges.map((edge) => [edge.source, edge.sourceHandle, edge.target, edge.targetHandle]),
    ]);
    if (cache.current.key !== key) {
      cache.current = { key, rows: buildRows(nodes, edges, inputs, outputs) };
    }
    rows = cache.current.rows;
  }

  const activeIndex = ready ? inputs.reduce((acc, node) => (acc << 1) | Number(node.data.state), 0) : -1;

  if (!open) {
    return (
      <Button variant="outline" size="sm" className="bg-card shadow-md" onClick={() => setOpen(true)}>
        <Table2 className="h-4 w-4" />
        Truth table
      </Button>
    );
  }

  return (
    <section
      aria-label="Truth table"
      className="flex w-72 max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-8rem)] flex-col overflow-hidden rounded-xl border bg-card shadow-md"
    >
      <div className="flex items-start justify-between gap-2 border-b px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">Truth table</h2>
          <p className="mt-1 text-xs text-muted-foreground">Updates as you edit the circuit</p>
        </div>
        <Button variant="ghost" size="sm" className="-mr-2 -mt-1 p-2" onClick={() => setOpen(false)} title="Close">
          <X className="h-4 w-4" />
        </Button>
      </div>

      {ready ? (
        <div className="overflow-y-auto p-2">
          <Table>
            <TableHeader>
              <TableRow>
                {inputs.map((node) => (
                  <TableHead key={node.id} className="h-8 px-2 text-center text-xs">
                    {node.data.label}
                  </TableHead>
                ))}
                {outputs.map((node, index) => (
                  <TableHead key={node.id} className={cn("h-8 px-2 text-center text-xs", index === 0 && "border-l")}>
                    {node.data.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row, rowIndex) => {
                const active = rowIndex === activeIndex;
                return (
                  <TableRow
                    key={row.inputs.map(Number).join("")}
                    aria-current={active ? "true" : undefined}
                    className={cn("transition-colors", active && "bg-primary/10 hover:bg-primary/10")}
                  >
                    {row.inputs.map((value, index) => (
                      <TableCell key={inputs[index].id} className="px-2 py-1.5 text-center">
                        <Bit value={value} />
                      </TableCell>
                    ))}
                    {row.outputs.map((value, index) => (
                      <TableCell
                        key={outputs[index].id}
                        className={cn("px-2 py-1.5 text-center", index === 0 && "border-l")}
                      >
                        <Bit value={value} strong />
                      </TableCell>
                    ))}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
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
