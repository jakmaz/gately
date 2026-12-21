"use client";

import { getTerminals } from "@gately/core/terminals";
import type { ComponentDefinition } from "@gately/core/types";
import { memo } from "react";
import { type GateGeometry, type GatePort, GateRenderer, type LogicGateProps } from "./base/index";

const ROW_SPACING = 20;
const BODY_INSET = 12;

/** One port per input and output of the component's circuit, labeled with their names. */
export function componentGeometry(definition: ComponentDefinition | undefined): GateGeometry {
  const { inputs, outputs } = definition ? getTerminals(definition.nodes) : { inputs: [], outputs: [] };
  const height = (Math.max(inputs.length, outputs.length, 1) + 1) * ROW_SPACING;
  const left = BODY_INSET;
  const edge = 80 - BODY_INSET;
  const top = BODY_INSET;
  const bottom = height - BODY_INSET;
  const radius = 6;

  const ports: GatePort[] = [
    ...inputs.map((column, index) => ({
      id: `input-${index}`,
      kind: "input" as const,
      index,
      side: "left" as const,
      x: 0,
      y: ROW_SPACING + index * ROW_SPACING,
      bodyX: BODY_INSET,
      bodyY: ROW_SPACING + index * ROW_SPACING,
      label: column.label,
    })),
    ...outputs.map((column, index) => ({
      id: `output-${index}`,
      kind: "output" as const,
      index,
      side: "right" as const,
      x: 80,
      y: ROW_SPACING + index * ROW_SPACING,
      bodyX: 80 - BODY_INSET,
      bodyY: ROW_SPACING + index * ROW_SPACING,
      label: column.label,
    })),
  ];

  return {
    bodyPath: `M${left + radius} ${top}H${edge - radius}Q${edge} ${top} ${edge} ${top + radius}V${bottom - radius}Q${edge} ${bottom} ${edge - radius} ${bottom}H${left + radius}Q${left} ${bottom} ${left} ${bottom - radius}V${top + radius}Q${left} ${top} ${left + radius} ${top}Z`,
    height,
    ports,
  };
}

export const CustomNode = memo(({ id, data, isConnectable }: LogicGateProps) => (
  <GateRenderer
    id={id}
    data={data}
    isConnectable={isConnectable}
    geometry={componentGeometry(data.component)}
    label="Component"
  >
    <span className="pointer-events-none absolute left-[18px] right-[18px] top-1/2 -translate-y-1/2 break-words text-center text-[10px] font-medium leading-tight text-foreground">
      {data.label}
    </span>
  </GateRenderer>
));

CustomNode.displayName = "CustomNode";
