"use client";

import { memo } from "react";
import { type GateGeometry, type GatePort, GateRenderer, type LogicGateProps } from "./base/index";

const LEFT = 12;
const RIGHT = 68;

interface Pin {
  id: string;
  y: number;
  pin: string;
  bar?: boolean;
  clock?: boolean;
}

function port(kind: "input" | "output", pin: Pin, index: number): GatePort {
  const input = kind === "input";
  return {
    id: pin.id,
    kind,
    index,
    side: input ? "left" : "right",
    x: input ? 0 : 80,
    y: pin.y,
    bodyX: input ? LEFT : RIGHT,
    bodyY: pin.y,
    pin: pin.pin,
    pinBar: pin.bar,
    pinInset: pin.clock ? 11 : undefined,
  };
}

/** A square body with named pins; a clock pin gets the usual edge-trigger triangle. */
function sequentialGeometry(inputs: Pin[], outputs: Pin[]): GateGeometry {
  const radius = 6;
  const triangles = inputs
    .filter((pin) => pin.clock)
    .map((pin) => `M${LEFT} ${pin.y - 5}L${LEFT + 7} ${pin.y}L${LEFT} ${pin.y + 5}`)
    .join("");

  return {
    bodyPath: `M${LEFT + radius} 12H${RIGHT - radius}Q${RIGHT} 12 ${RIGHT} ${12 + radius}V${68 - radius}Q${RIGHT} 68 ${RIGHT - radius} 68H${LEFT + radius}Q${LEFT} 68 ${LEFT} ${68 - radius}V${12 + radius}Q${LEFT} 12 ${LEFT + radius} 12Z`,
    extraPath: triangles || undefined,
    ports: [
      ...inputs.map((pin, index) => port("input", pin, index)),
      ...outputs.map((pin, index) => port("output", pin, index)),
    ],
  };
}

const QS: Pin[] = [
  { id: "output-0", y: 20, pin: "Q" },
  { id: "output-1", y: 60, pin: "Q", bar: true },
];

export const DFF_GEOMETRY = sequentialGeometry(
  [
    { id: "input-0", y: 20, pin: "D" },
    { id: "input-1", y: 60, pin: "CLK", clock: true },
  ],
  QS,
);

export const TFF_GEOMETRY = sequentialGeometry(
  [
    { id: "input-0", y: 20, pin: "T" },
    { id: "input-1", y: 60, pin: "CLK", clock: true },
  ],
  QS,
);

export const JKFF_GEOMETRY = sequentialGeometry(
  [
    { id: "input-0", y: 20, pin: "J" },
    { id: "input-1", y: 60, pin: "K" },
    { id: "input-2", y: 40, pin: "CLK", clock: true },
  ],
  QS,
);

export const DLATCH_GEOMETRY = sequentialGeometry(
  [
    { id: "input-0", y: 20, pin: "D" },
    { id: "input-1", y: 60, pin: "EN" },
  ],
  QS,
);

export const DFFNode = memo(({ id, data, isConnectable }: LogicGateProps) => (
  <GateRenderer id={id} data={data} isConnectable={isConnectable} geometry={DFF_GEOMETRY} label="D flip-flop" />
));
DFFNode.displayName = "DFFNode";

export const TFFNode = memo(({ id, data, isConnectable }: LogicGateProps) => (
  <GateRenderer id={id} data={data} isConnectable={isConnectable} geometry={TFF_GEOMETRY} label="T flip-flop" />
));
TFFNode.displayName = "TFFNode";

export const JKFFNode = memo(({ id, data, isConnectable }: LogicGateProps) => (
  <GateRenderer id={id} data={data} isConnectable={isConnectable} geometry={JKFF_GEOMETRY} label="JK flip-flop" />
));
JKFFNode.displayName = "JKFFNode";

export const DLatchNode = memo(({ id, data, isConnectable }: LogicGateProps) => (
  <GateRenderer id={id} data={data} isConnectable={isConnectable} geometry={DLATCH_GEOMETRY} label="D latch" />
));
DLatchNode.displayName = "DLatchNode";
