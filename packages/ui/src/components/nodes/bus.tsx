"use client";

import { BUS_MAX_BITS, BUS_MIN_BITS, bitsToValue, clampBits, valueToBits } from "@gately/core/simulator";
import { cn } from "@gately/core/utils";
import { memo } from "react";
import { ContextMenuItem } from "../ui/context-menu";
import { type GateGeometry, type GatePort, GateRenderer, type LogicGateProps } from "./base/index";
import { useGateActions } from "./base/use-gate-actions";

const BIT_SPACING = 20;
const BODY_INSET = 12;
const WIDTH_OPTIONS = [2, 4, 8].filter((bits) => bits >= BUS_MIN_BITS && bits <= BUS_MAX_BITS);

// Ports sit on the shared grid: one row per bit, with a spare row of padding below.
function busLayout(bits: number) {
  const height = (bits + 1) * BIT_SPACING;
  return {
    height,
    rows: Array.from({ length: bits }, (_, index) => ({
      bit: bits - 1 - index,
      index,
      y: BIT_SPACING + index * BIT_SPACING,
    })),
  };
}

/** A column of `bits` ports, most significant bit on top. Inputs sit on the left, outputs on the right. */
export function busGeometry(kind: "input" | "output", bits: number): GateGeometry {
  const { height, rows } = busLayout(bits);
  const right = kind === "input";
  const ports: GatePort[] = rows.map(({ y, index }) => ({
    id: right ? `output-${index}` : `input-${index}`,
    kind: right ? "output" : "input",
    index,
    side: right ? "right" : "left",
    x: right ? 80 : 0,
    y,
    bodyX: right ? 80 - BODY_INSET : BODY_INSET,
    bodyY: y,
  }));
  const left = BODY_INSET;
  const edge = 80 - BODY_INSET;
  const top = BODY_INSET;
  const bottom = height - BODY_INSET;
  const radius = 6;

  return {
    bodyPath: `M${left + radius} ${top}H${edge - radius}Q${edge} ${top} ${edge} ${top + radius}V${bottom - radius}Q${edge} ${bottom} ${edge - radius} ${bottom}H${left + radius}Q${left} ${bottom} ${left} ${bottom - radius}V${top + radius}Q${left} ${top} ${left + radius} ${top}Z`,
    height,
    renamable: kind,
    ports,
  };
}

function useBus(data: LogicGateProps["data"]) {
  const bits = clampBits(data.bits);
  return { bits, layout: busLayout(bits) };
}

function WidthItems({ current, onChange }: { current: number; onChange: (bits: number) => void }) {
  return WIDTH_OPTIONS.map((bits) => (
    <ContextMenuItem key={bits} onClick={() => onChange(bits)} disabled={bits === current}>
      {bits}-bit width
    </ContextMenuItem>
  ));
}

function BusLabel({ data, value }: { data: LogicGateProps["data"]; value: number }) {
  return (
    <>
      <span className="pointer-events-none absolute inset-x-0 -top-5 truncate text-center font-mono text-[11px] font-medium text-foreground">
        {data.label}
      </span>
      <span
        className="pointer-events-none absolute inset-x-0 text-center font-mono text-[11px] text-muted-foreground"
        style={{ top: "calc(100% + 4px)" }}
      >
        = {value}
      </span>
    </>
  );
}

export const BusInputNode = memo(({ id, data, isConnectable }: LogicGateProps) => {
  const { updateData } = useGateActions(id);
  const { bits, layout } = useBus(data);
  const value = data.value ?? 0;
  const current = valueToBits(value, bits);

  const setBit = (index: number) => {
    const next = [...current];
    next[index] = !next[index];
    updateData({ bits, value: bitsToValue(next), state: next.some(Boolean) });
  };

  const setWidth = (width: number) => {
    const clamped = Math.min(value, 2 ** width - 1);
    updateData({ bits: width, value: clamped, state: clamped > 0 });
  };

  return (
    <GateRenderer
      id={id}
      data={data}
      isConnectable={isConnectable}
      geometry={busGeometry("input", bits)}
      label="Bus input"
      menuItems={<WidthItems current={bits} onChange={setWidth} />}
    >
      <BusLabel data={data} value={value} />
      {layout.rows.map(({ bit, index, y }) => (
        <button
          key={bit}
          type="button"
          className={cn(
            "nopan absolute left-4 w-12 -translate-y-1/2 cursor-pointer rounded-sm font-mono text-xs leading-[18px] outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
            current[index] ? "text-signal-high font-semibold" : "text-signal-low",
          )}
          style={{ top: y, height: BIT_SPACING - 2 }}
          aria-label={`${data.label} bit ${bit}: ${Number(current[index])}`}
          aria-pressed={current[index]}
          onClick={(event) => {
            event.stopPropagation();
            setBit(index);
          }}
        >
          {current[index] ? 1 : 0}
        </button>
      ))}
    </GateRenderer>
  );
});

BusInputNode.displayName = "BusInputNode";

export const BusOutputNode = memo(({ id, data, isConnectable }: LogicGateProps) => {
  const { updateData } = useGateActions(id);
  const { bits, layout } = useBus(data);
  const inputs = Array.from({ length: bits }, (_, index) => data.inputs?.[index] ?? false);

  return (
    <GateRenderer
      id={id}
      data={data}
      isConnectable={isConnectable}
      geometry={busGeometry("output", bits)}
      label="Bus output"
      menuItems={<WidthItems current={bits} onChange={(width) => updateData({ bits: width })} />}
    >
      <BusLabel data={data} value={bitsToValue(inputs)} />
      {layout.rows.map(({ bit, index, y }) => (
        <span
          key={bit}
          className={cn(
            "pointer-events-none absolute left-4 w-12 -translate-y-1/2 text-center font-mono text-xs leading-[18px]",
            inputs[index] ? "text-signal-high font-semibold" : "text-signal-low",
          )}
          style={{ top: y }}
        >
          {inputs[index] ? 1 : 0}
        </span>
      ))}
    </GateRenderer>
  );
});

BusOutputNode.displayName = "BusOutputNode";
