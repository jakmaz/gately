"use client";

import { CIRCUIT_EXAMPLES } from "@gately/core/circuit-examples";
import { circuitToText, parseCircuit } from "@gately/core/circuit-text";
import type { ComponentDefinition, GateNodeProps } from "@gately/core/types";
import { cn } from "@gately/core/utils";
import { type Edge, type Node, useReactFlow } from "@xyflow/react";
import { Blocks, CircleHelp, CodeXml, Download, Play, X } from "lucide-react";
import { nanoid } from "nanoid";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { simulateCircuit } from "../../hooks/simulator-utils";
import { LIBRARY_FOLDER_NAME, saveToLibrary } from "../../hooks/use-file-system";
import { useSettingsStore } from "../../hooks/use-settings-store";
import { Button } from "../ui/button";
import { Label } from "../ui/label";
import { Switch } from "../ui/switch";
import { toast } from "../ui/toast";
import { HighlightedCode } from "./code-highlight";

const LIVE_DELAY_MS = 400;
const MAX_SHOWN_ERRORS = 4;

const SYNTAX: { title: string; lines: string[] }[] = [
  { title: "Inputs", lines: ["in a, b", "in x[4] = 4'd5", "push p", "clock clk 2hz", "tick step"] },
  {
    title: "Gates",
    lines: ["y = a and b or not c", "y = a & b | !c", "y = mux(a, b, s)", "q, qn = dff(d, clk)", "q <= d on clk"],
  },
  {
    title: "Numbers and buses",
    lines: ["1   0   4'b0101   4'd5   0xF", "a[2]   a[3:1]   {a, b}", "y = a & b   (bit by bit)"],
  },
  {
    title: "Parts",
    lines: ["module add(a, b) -> (s, c)", "  s = a xor b", "  c = a and b", "end", "s, c = add(x, y)"],
  },
  { title: "Outputs", lines: ["out y", "out y = a and b", "_  is an unconnected pin"] },
];

const PLACEHOLDER = `# Describe a circuit, then press Apply
in x, y
q = x and y
out q`;

interface CodePanelProps {
  /** Swaps the whole circuit. React Flow's own setNodes would keep nodes that are missing from the new list. */
  onReplace: (nodes: Node<GateNodeProps>[], edges: Edge[]) => void;
}

export function CodePanel({ onReplace }: CodePanelProps) {
  const { getNodes, getEdges, fitView } = useReactFlow<Node<GateNodeProps>, Edge>();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [live, setLive] = useState(false);
  const [help, setHelp] = useState(false);
  const [skipped, setSkipped] = useState<string[]>([]);
  const gutter = useRef<HTMLDivElement>(null);
  const highlight = useRef<HTMLPreElement>(null);

  const parsed = useMemo(() => (text.trim() === "" ? null : parseCircuit(text, { makeId: nanoid })), [text]);
  const errorList = parsed && !parsed.ok ? parsed.errors : [];
  const errorLines = new Set(errorList.map((error) => error.line));
  const lineCount = Math.max(text.split("\n").length, 6);

  const load = () => {
    const written = circuitToText(getNodes(), getEdges());
    setText(written.text);
    setSkipped(written.skipped);
  };

  const modules = parsed?.ok ? parsed.modules : [];

  // A module is a circuit on its own, so it can be kept as a file next to the others and reused from there.
  const saveModule = (definition: ComponentDefinition) => {
    const saved = saveToLibrary(definition.name, {
      nodes: definition.nodes.map((node) => ({ ...node, selected: false })),
      edges: definition.edges,
    });
    if ("error" in saved) {
      toast.add({ type: "error", title: `Could not save ${definition.name}`, description: saved.error });
      return;
    }
    toast.add({
      type: "success",
      title: `Saved "${saved.name}" to ${LIBRARY_FOLDER_NAME}`,
      description: 'Open the file menu and choose "Use as component" to place it in a circuit',
    });
  };

  const apply = useCallback(() => {
    if (!parsed?.ok) return;
    const hadCircuit = getNodes().length > 0;
    const simulated = simulateCircuit(parsed.nodes, parsed.edges, useSettingsStore.getState().settings);
    onReplace(simulated.nodes, simulated.edges);
    requestAnimationFrame(() =>
      fitView({ padding: { top: "80px", right: "80px", bottom: "340px", left: "340px" }, duration: 400 }),
    );
    if (hadCircuit && !live) {
      toast.add({ type: "success", title: "Circuit replaced", description: "Undo with Ctrl/Cmd + Z" });
    }
  }, [parsed, live, getNodes, onReplace, fitView]);

  // While live, every valid edit rebuilds the circuit after a short pause. This replaces the whole circuit, so
  // toggle states and flip-flop contents start over with each rebuild.
  useEffect(() => {
    if (!live || !parsed?.ok) return;
    const timer = setTimeout(apply, LIVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [live, parsed, apply]);

  if (!open) {
    return (
      <Button
        variant="outline"
        size="sm"
        className="bg-card shadow-md"
        onClick={() => {
          setOpen(true);
          if (text === "" && getNodes().length > 0) load();
        }}
      >
        <CodeXml className="h-4 w-4" />
        Code
      </Button>
    );
  }

  return (
    <section
      aria-label="Circuit code"
      className="nowheel flex max-h-[calc(100dvh-6rem)] w-[44rem] max-w-[calc(100vw-2rem)] flex-col overflow-y-auto rounded-xl border bg-card shadow-md"
    >
      <div className="flex items-start justify-between gap-2 border-b px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">Circuit code</h2>
          <p className="mt-1 text-xs text-muted-foreground">Write the circuit as text and it is drawn for you</p>
        </div>
        <Button variant="ghost" size="sm" className="-mr-2 -mt-1 p-2" onClick={() => setOpen(false)} title="Close">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-b px-4 py-2">
        <span className="mr-1 text-xs text-muted-foreground">Examples</span>
        {CIRCUIT_EXAMPLES.map((example) => (
          <Button
            key={example.name}
            variant="outline"
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => {
              setText(example.code);
              setSkipped([]);
            }}
          >
            {example.name}
          </Button>
        ))}
        <Button
          variant={help ? "secondary" : "ghost"}
          size="sm"
          className="ml-auto h-6 px-2 text-xs"
          aria-expanded={help}
          onClick={() => setHelp(!help)}
        >
          <CircleHelp className="h-3.5 w-3.5" />
          Syntax
        </Button>
      </div>

      {help && (
        <div className="grid max-h-40 grid-cols-2 gap-x-6 gap-y-3 overflow-y-auto border-b bg-muted/20 px-4 py-3 sm:grid-cols-3">
          {SYNTAX.map((group) => (
            <div key={group.title}>
              <h3 className="mb-1 text-xs font-medium text-muted-foreground">{group.title}</h3>
              <pre className="whitespace-pre-wrap font-mono text-[11px] leading-5">{group.lines.join("\n")}</pre>
            </div>
          ))}
        </div>
      )}

      <div className="relative flex h-44 border-b bg-background">
        <div
          ref={gutter}
          aria-hidden="true"
          className="w-10 shrink-0 select-none overflow-hidden border-r bg-muted/30 py-2 pr-2 text-right font-mono text-xs leading-5 text-muted-foreground"
        >
          {Array.from({ length: lineCount }, (_, index) => index + 1).map((line) => (
            <div key={line} className={cn(errorLines.has(line) && "font-semibold text-destructive")}>
              {line}
            </div>
          ))}
        </div>
        {/* The colors come from a <pre> drawn behind a transparent <textarea>: the textarea keeps typing, selection
            and the caret working natively, and the <pre> only paints. Both use the same font, padding and
            scroll position, which onScroll keeps in step. */}
        <div className="relative min-w-0 flex-1">
          <pre
            ref={highlight}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre px-3 py-2 font-mono text-xs leading-5"
          >
            <HighlightedCode text={text} errors={errorList} />
          </pre>
          <textarea
            aria-label="Circuit code"
            aria-invalid={parsed?.ok === false || undefined}
            className="nodrag nopan absolute inset-0 h-full w-full resize-none whitespace-pre bg-transparent px-3 py-2 font-mono text-xs leading-5 text-transparent caret-foreground outline-none selection:bg-primary/25 placeholder:text-muted-foreground/60"
            value={text}
            placeholder={PLACEHOLDER}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            wrap="off"
            onChange={(event) => {
              setText(event.target.value);
              setSkipped([]);
            }}
            onScroll={(event) => {
              const { scrollTop, scrollLeft } = event.currentTarget;
              if (gutter.current) gutter.current.scrollTop = scrollTop;
              if (highlight.current) {
                highlight.current.scrollTop = scrollTop;
                highlight.current.scrollLeft = scrollLeft;
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                apply();
              }
            }}
          />
        </div>
      </div>

      <div className="space-y-1 px-4 py-2 text-xs" aria-live="polite">
        {parsed === null && <p className="text-muted-foreground">Pick an example, or start typing.</p>}
        {parsed?.ok && (
          <p className="text-muted-foreground">
            Ready: {parsed.nodes.length} components, {parsed.edges.length} wires
          </p>
        )}
        {parsed?.ok === false && (
          <ul className="space-y-0.5 text-destructive">
            {parsed.errors.slice(0, MAX_SHOWN_ERRORS).map((error) => (
              <li key={`${error.line}-${error.column}-${error.message}`}>
                <span className="font-mono">
                  Line {error.line}
                  {error.column ? `, col ${error.column}` : ""}:
                </span>{" "}
                {error.message}
              </li>
            ))}
            {parsed.errors.length > MAX_SHOWN_ERRORS && (
              <li className="text-muted-foreground">and {parsed.errors.length - MAX_SHOWN_ERRORS} more</li>
            )}
          </ul>
        )}
        {skipped.length > 0 && (
          <p className="text-muted-foreground">Not shown as text: {skipped.join(", ")} (buses and components).</p>
        )}
      </div>

      {modules.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t px-4 py-2">
          <span className="mr-1 text-xs text-muted-foreground">Parts</span>
          {modules.map((definition) => (
            <Button
              key={definition.name}
              variant="outline"
              size="sm"
              className="h-6 px-2 font-mono text-xs"
              title={`Save ${definition.name} as its own circuit in ${LIBRARY_FOLDER_NAME}`}
              onClick={() => saveModule(definition)}
            >
              <Blocks className="h-3.5 w-3.5" />
              {definition.name}
            </Button>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 border-t p-3">
        <div className="flex items-center gap-2">
          <Switch id="code-live" size="sm" checked={live} onCheckedChange={setLive} />
          <Label htmlFor="code-live" className="text-xs font-normal">
            Update the canvas as I type
          </Label>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} title="Write the current circuit as text">
            <Download className="h-4 w-4" />
            Load from canvas
          </Button>
          <Button size="sm" disabled={!parsed?.ok} onClick={apply} title="Draw this circuit (Ctrl/Cmd + Enter)">
            <Play className="h-4 w-4" />
            Apply
          </Button>
        </div>
      </div>
    </section>
  );
}
