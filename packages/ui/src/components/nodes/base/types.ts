import type { LogicGateProps } from "@gately/core/types";
import type { ReactNode } from "react";

/** A port's connection point and the other end of its visible lead. */
export interface GatePort {
  id: string;
  kind: "input" | "output";
  index: number;
  side: "left" | "right" | "bottom";
  x: number;
  y: number;
  bodyX: number;
  bodyY: number;
  /** Name shown when hovering the port; defaults to "input 1", "output 2" and so on. */
  label?: string;
  /** Short name drawn inside the body next to the port, such as "D" or "CLK". */
  pin?: string;
  /** Draws a bar over the pin name, for inverted outputs. */
  pinBar?: boolean;
  /** Distance of the pin name from the body edge; defaults to 5. */
  pinInset?: number;
}

export interface GateGeometry {
  bodyPath: string;
  extraPath?: string;
  bubble?: { cx: number; cy: number; r: number };
  terminal?: "toggle" | "push" | "output";
  /** Frame height when it differs from the default; ports use this coordinate space. */
  height?: number;
  /** Nodes that are not terminals but can still be renamed, such as buses. */
  renamable?: "input" | "output";
  ports: readonly GatePort[];
}

export interface GateRendererProps {
  id: string;
  data: LogicGateProps["data"];
  isConnectable: boolean;
  geometry: GateGeometry;
  label: string;
  children?: ReactNode;
  canToggle?: boolean;
  /** Extra items for the node's context menu. */
  menuItems?: ReactNode;
}

export type { LogicGateProps };
