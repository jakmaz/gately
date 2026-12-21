"use client";

import { memo } from "react";
import { ContextMenuItem, ContextMenuSeparator } from "../ui/context-menu";
import { type GateGeometry, GateRenderer, type LogicGateProps } from "./base/index";
import { useGateActions } from "./base/use-gate-actions";

export const CONSTANT_GEOMETRY: GateGeometry = {
  bodyPath: "M18 12H62Q68 12 68 18V62Q68 68 62 68H18Q12 68 12 62V18Q12 12 18 12Z",
  ports: [{ id: "output", kind: "output", index: 0, side: "right", x: 80, y: 40, bodyX: 68, bodyY: 40 }],
};

/** A fixed 0 or 1, for tying a pin high or low. Unlike a toggle it is not an input of the circuit. */
export const ConstantNode = memo(({ id, data, isConnectable }: LogicGateProps) => {
  const { updateData } = useGateActions(id);

  return (
    <GateRenderer
      id={id}
      data={data}
      isConnectable={isConnectable}
      geometry={CONSTANT_GEOMETRY}
      label="Constant"
      menuItems={
        <>
          <ContextMenuItem onClick={() => updateData({ state: !data.state, label: data.state ? "0" : "1" })}>
            Set to {data.state ? 0 : 1}
          </ContextMenuItem>
          <ContextMenuSeparator />
        </>
      }
    >
      <span
        className={`pointer-events-none absolute left-3 top-3 flex size-14 items-center justify-center font-mono text-[22px] font-medium ${
          data.state ? "text-signal-high" : "text-foreground"
        }`}
      >
        {data.state ? 1 : 0}
      </span>
    </GateRenderer>
  );
});

ConstantNode.displayName = "ConstantNode";
