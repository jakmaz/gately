"use client";

import { cn } from "@gately/core/utils";
import { Pause, Play } from "lucide-react";
import { memo, useEffect, useRef } from "react";
import { ContextMenuItem, ContextMenuSeparator } from "../ui/context-menu";
import { type GateGeometry, GateRenderer, type LogicGateProps } from "./base/index";
import { useGateActions } from "./base/use-gate-actions";

export const DEFAULT_CLOCK_PERIOD = 1000;
const TICK_PULSE_MS = 150;
const CLOCK_RATES = [0.5, 1, 2, 5, 10];

const periodOf = (hz: number) => Math.round(1000 / hz);
const rateOf = (period: number) => 1000 / period;
const formatRate = (period: number) => `${Number(rateOf(period).toFixed(2))} Hz`;

const SQUARE_BODY = "M18 12H62Q68 12 68 18V62Q68 68 62 68H18Q12 68 12 62V18Q12 12 18 12Z";

export const CLOCK_GEOMETRY: GateGeometry = {
  bodyPath: SQUARE_BODY,
  // One cycle of a square wave.
  extraPath: "M22 44V30H34V44H46V30H58V44",
  renamable: "input",
  ports: [{ id: "output", kind: "output", index: 0, side: "right", x: 80, y: 40, bodyX: 68, bodyY: 40 }],
};

export const TICK_GEOMETRY: GateGeometry = {
  bodyPath: "M40 12A28 28 0 1 1 40 68A28 28 0 1 1 40 12Z",
  // A single pulse.
  extraPath: "M24 46H34V32H46V46H56",
  renamable: "input",
  ports: [{ id: "output", kind: "output", index: 0, side: "right", x: 80, y: 40, bodyX: 68, bodyY: 40 }],
};

function Caption({ label, className }: { label: string; className?: string }) {
  return (
    <span
      className={cn(
        "pointer-events-none absolute inset-x-0 -top-5 truncate text-center font-mono text-[11px] font-medium",
        className,
      )}
    >
      {label}
    </span>
  );
}

export const ClockNode = memo(({ id, data, isConnectable }: LogicGateProps) => {
  const { updateState, updateData } = useGateActions(id);
  const running = data.running ?? true;
  const period = data.period ?? DEFAULT_CLOCK_PERIOD;

  useEffect(() => {
    if (!running || data.preview) return;
    const timer = setInterval(() => updateState((state) => !state), period / 2);
    return () => clearInterval(timer);
  }, [running, period, updateState, data.preview]);

  return (
    <GateRenderer
      id={id}
      data={data}
      isConnectable={isConnectable}
      geometry={CLOCK_GEOMETRY}
      label="Clock"
      menuItems={
        <>
          <ContextMenuItem onClick={() => updateData({ running: !running, period })}>
            {running ? <Pause /> : <Play />}
            {running ? "Pause clock" : "Resume clock"}
          </ContextMenuItem>
          {CLOCK_RATES.map((hz) => (
            <ContextMenuItem
              key={hz}
              disabled={periodOf(hz) === period}
              onClick={() => updateData({ period: periodOf(hz), running })}
            >
              {hz} Hz
            </ContextMenuItem>
          ))}
          <ContextMenuSeparator />
        </>
      }
    >
      <Caption label={data.label} className="text-foreground" />
      <span className="pointer-events-none absolute inset-x-0 top-[50px] text-center font-mono text-[9px] text-muted-foreground">
        {running ? formatRate(period) : "paused"}
      </span>
      <button
        type="button"
        className="nopan absolute left-3 top-3 size-14 cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        aria-label={`${data.label}, clock at ${formatRate(period)}, ${running ? "running" : "paused"}`}
        aria-pressed={running}
        title={running ? "Click to pause" : "Click to resume"}
        onClick={(event) => {
          event.stopPropagation();
          updateData({ running: !running, period });
        }}
      />
    </GateRenderer>
  );
});

ClockNode.displayName = "ClockNode";

export const TickNode = memo(({ id, data, isConnectable }: LogicGateProps) => {
  const { updateState } = useGateActions(id);
  const release = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(release.current), []);

  const pulse = () => {
    clearTimeout(release.current);
    updateState(true);
    release.current = setTimeout(() => updateState(false), TICK_PULSE_MS);
  };

  return (
    <GateRenderer
      id={id}
      data={data}
      isConnectable={isConnectable}
      geometry={TICK_GEOMETRY}
      label="Tick"
      menuItems={
        <>
          <ContextMenuItem onClick={pulse}>Send a tick</ContextMenuItem>
          <ContextMenuSeparator />
        </>
      }
    >
      <Caption label={data.label} className="text-foreground" />
      <button
        type="button"
        className="nopan absolute left-3 top-3 size-14 cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        aria-label={`${data.label}, send one tick`}
        title="Send one tick"
        onClick={(event) => {
          event.stopPropagation();
          pulse();
        }}
      />
    </GateRenderer>
  );
});

TickNode.displayName = "TickNode";
