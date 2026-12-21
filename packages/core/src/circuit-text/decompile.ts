import type { Edge, Node } from "@xyflow/react";
import { clampBits } from "../bits";
import { type Column, getTerminals } from "../terminals";
import type { ComponentDefinition, GateNodeProps } from "../types";
import { DEFAULT_PERIOD_MS, GATES, isReserved, TYPE_TO_FN } from "./gates";

export interface DecompileResult {
  text: string;
  /** Things that cannot be written as text, such as a clock inside a component. */
  skipped: string[];
}

interface Registry {
  /** Module text by structure, so identical components share one module. */
  modules: Map<string, { name: string; text: string }>;
  order: string[];
  names: Set<string>;
  skipped: Set<string>;
}

const INFIX = new Set(["and", "or", "xor", "nand", "nor", "xnor"]);
const SOURCE_TYPES = new Set(["toggleNode", "pushNode", "clockNode", "tickNode", "busInputNode"]);
// Labels a gate gets when nobody renamed it; they say nothing about the gate's role, so they are not reused as names.
const DEFAULT_GATE_LABELS = new Set([...Object.keys(GATES), "buffer", "buff", "d ff", "t ff", "jk ff", "d latch"]);

const byPosition = (a: Node<GateNodeProps>, b: Node<GateNodeProps>) =>
  a.position.x - b.position.x || a.position.y - b.position.y;

const handleIndex = (handle: string | null | undefined, prefix: string) => {
  if (!handle || handle === prefix) return 0;
  const index = Number.parseInt(handle.slice(prefix.length + 1), 10);
  return Number.isFinite(index) && index >= 0 ? index : 0;
};

function toIdentifier(label: string) {
  const cleaned = label
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (cleaned === "") return "";
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned;
}

/** Consecutive columns of the same node are the bits of one bus. */
function groupColumns(columns: Column[]) {
  const groups: { nodeId: string; width: number; label: string }[] = [];
  for (const column of columns) {
    const last = groups[groups.length - 1];
    if (last && last.nodeId === column.nodeId && column.bit !== undefined) last.width += 1;
    else groups.push({ nodeId: column.nodeId, width: 1, label: column.label });
  }
  return groups;
}

/** Same structure, same module: node states and positions do not matter. */
function structureKey(definition: ComponentDefinition): string {
  return JSON.stringify([
    definition.name,
    definition.nodes.map((node) => [
      node.id,
      node.type,
      node.data.label,
      node.data.bits,
      node.data.component ? structureKey(node.data.component) : undefined,
    ]),
    definition.edges.map((edge) => [edge.source, edge.sourceHandle, edge.target, edge.targetHandle]),
  ]);
}

function uniqueIn(set: Set<string>, base: string, fallback: string) {
  let candidate = base === "" || isReserved(base) ? fallback : base;
  for (let n = 2; set.has(candidate); n++) candidate = `${base || fallback}_${n}`;
  set.add(candidate);
  return candidate;
}

interface Scope {
  lines: string[];
  /** Module header pieces, in terminal order. */
  params: string[];
  results: string[];
}

/**
 * Writes one scope (the main circuit, or the inside of a component) as statements. The hard part is naming,
 * because a canvas circuit has labels but no signal names: inputs keep their label, a gate that feeds an
 * output takes that output's name so the pair reads as one signal, and the rest get `g1`, `g2`, ...
 */
function writeScope(nodes: Node<GateNodeProps>[], edges: Edge[], kind: "main" | "module", registry: Registry): Scope {
  const inModule = kind === "module";
  const used = new Set<string>();
  const byId = new Map(nodes.map((node) => [node.id, node]));

  const skippedIds = new Set<string>();
  const supported = nodes.filter((node) => {
    const type = node.type ?? "";
    const known =
      SOURCE_TYPES.has(type) ||
      type in TYPE_TO_FN ||
      ["constNode", "outputNode", "busOutputNode", "customNode"].includes(type);
    // A clock or tick inside a component has nothing to drive it, and modules take their inputs from the header.
    const unsupported = !known || (inModule && (type === "clockNode" || type === "tickNode"));
    if (unsupported) {
      skippedIds.add(node.id);
      registry.skipped.add(node.data.label);
    }
    return !unsupported;
  });
  const live = new Set(supported.map((node) => node.id));

  // --- names ---------------------------------------------------------------------------------

  const incoming = new Map<string, Map<number, { id: string; port: number }>>();
  for (const edge of edges) {
    if (!live.has(edge.source) || !live.has(edge.target)) continue;
    const inputs = incoming.get(edge.target) ?? new Map();
    inputs.set(handleIndex(edge.targetHandle, "input"), {
      id: edge.source,
      port: handleIndex(edge.sourceHandle, "output"),
    });
    incoming.set(edge.target, inputs);
  }

  const names = new Map<string, string>();
  /** One name per output of gates with several outputs and of component instances. */
  const outputNames = new Map<string, string[]>();
  const busWidths = new Map<string, number>();
  const instances = new Map<
    string,
    { module: string; inputs: ReturnType<typeof groupColumns>; outputs: ReturnType<typeof groupColumns> }
  >();
  const counters = { input: 0, gate: 0, part: 0 };

  // Inputs keep their own labels.
  for (const node of supported.filter((candidate) => SOURCE_TYPES.has(candidate.type ?? ""))) {
    const name = uniqueIn(used, toIdentifier(node.data.label), `in${++counters.input}`);
    names.set(node.id, name);
    if (node.type === "busInputNode") busWidths.set(name, clampBits(node.data.bits));
  }

  // Claim names before generating any, so `out sum` and the gate behind it end up as one `sum` instead of
  // `sum = g1` followed by `out sum`.
  const claimed = new Map<string, string>();
  for (const sink of supported.filter((candidate) => candidate.type === "outputNode")) {
    const source = incoming.get(sink.id)?.get(0);
    const from = source ? byId.get(source.id) : undefined;
    if (!source || !from || SOURCE_TYPES.has(from.type ?? "") || from.type === "constNode") continue;
    const key = `${source.id}:${source.port}`;
    const label = toIdentifier(sink.data.label);
    if (claimed.has(key) || label === "" || isReserved(label) || used.has(label)) continue;
    used.add(label);
    claimed.set(key, label);
  }

  for (const node of supported) {
    const type = node.type ?? "";
    if (SOURCE_TYPES.has(type) || type === "outputNode" || type === "busOutputNode" || type === "constNode") continue;

    if (type === "customNode") {
      const definition = node.data.component;
      if (!definition) {
        skippedIds.add(node.id);
        registry.skipped.add(node.data.label);
        continue;
      }
      const terminals = getTerminals(definition.nodes);
      const outputs = groupColumns(terminals.outputs);
      const instance = `u${++counters.part}`;
      names.set(node.id, instance);
      let port = 0;
      outputNames.set(
        node.id,
        outputs.map((group, index) => {
          const start = port;
          port += group.width;
          const preferred = group.width === 1 ? claimed.get(`${node.id}:${start}`) : undefined;
          const given = toIdentifier(node.data.pinNames?.[index] ?? "");
          const name =
            preferred ??
            uniqueIn(used, given || toIdentifier(group.label.replace(/\[\d+\]$/, "")), `${instance}_${index}`);
          if (group.width > 1) busWidths.set(name, group.width);
          return name;
        }),
      );
      instances.set(node.id, {
        module: moduleFor(definition, registry),
        inputs: groupColumns(terminals.inputs),
        outputs,
      });
      continue;
    }

    const label = node.data.label.trim();
    const reusable = !DEFAULT_GATE_LABELS.has(label.toLowerCase());
    const name =
      claimed.get(`${node.id}:0`) ?? uniqueIn(used, reusable ? toIdentifier(label) : "", `g${++counters.gate}`);
    names.set(node.id, name);
    const spec = GATES[TYPE_TO_FN[type] ?? ""];
    if (spec && spec.outputs > 1) {
      const pins = node.data.pinNames ?? [];
      outputNames.set(
        node.id,
        Array.from({ length: spec.outputs }, (_, index) =>
          index === 0
            ? name
            : (claimed.get(`${node.id}:${index}`) ??
              uniqueIn(used, toIdentifier(pins[index] ?? ""), `${name}_${index}`)),
        ),
      );
    }
  }

  // --- references ----------------------------------------------------------------------------

  const referenceTo = (source: { id: string; port: number } | undefined): string => {
    if (!source) return "_";
    const node = byId.get(source.id);
    if (!node || !live.has(source.id)) return "_";
    const name = names.get(source.id);
    switch (node.type) {
      case "constNode":
        return node.data.state ? "1" : "0";
      case "busInputNode":
        return `${name}[${clampBits(node.data.bits) - 1 - source.port}]`;
      case "customNode": {
        const instance = instances.get(source.id);
        const column = byId.get(source.id)?.data.component
          ? getTerminals(node.data.component?.nodes ?? []).outputs[source.port]
          : undefined;
        const outputs = outputNames.get(source.id);
        if (!instance || !column || !outputs) return "_";
        const group = instance.outputs.findIndex((candidate) => candidate.nodeId === column.nodeId);
        const base = outputs[group];
        const width = instance.outputs[group]?.width ?? 1;
        return base === undefined ? "_" : width === 1 ? base : `${base}[${width - 1 - (column.bit ?? 0)}]`;
      }
      default:
        return outputNames.get(source.id)?.[source.port] ?? name ?? "_";
    }
  };

  /**
   * Writes several bits as one value: a[3], a[2], a[1], a[0] collapses to a, but only when `a` really is that
   * wide (a[3:0] of an 8-bit bus must stay a slice). Anything else becomes a {…} join.
   */
  const together = (refs: string[]): string => {
    const [first] = refs;
    if (first === undefined) return "_";
    if (refs.length === 1) return first;
    const match = /^(.+)\[(\d+)\]$/.exec(first);
    const base = match?.[1];
    if (
      base &&
      busWidths.get(base) === refs.length &&
      refs.every((ref, index) => ref === `${base}[${refs.length - 1 - index}]`)
    ) {
      return base;
    }
    return `{${refs.join(", ")}}`;
  };

  // --- statements ----------------------------------------------------------------------------

  const of = (predicate: (node: Node<GateNodeProps>) => boolean) => supported.filter(predicate).sort(byPosition);
  const lines: string[] = [];
  const params: string[] = [];
  const results: string[] = [];

  const terminals = getTerminals(supported);
  if (inModule) {
    for (const group of groupColumns(terminals.inputs)) {
      const name = names.get(group.nodeId) ?? "_";
      params.push(group.width > 1 ? `${name}[${group.width}]` : name);
    }
  } else {
    const toggles = of((node) => node.type === "toggleNode");
    const off = toggles.filter((node) => !node.data.state);
    if (off.length > 0) lines.push(`in ${off.map((node) => names.get(node.id)).join(", ")}`);
    for (const node of toggles.filter((candidate) => candidate.data.state)) lines.push(`in ${names.get(node.id)} = 1`);
    for (const node of of((candidate) => candidate.type === "busInputNode")) {
      const bits = clampBits(node.data.bits);
      const value = node.data.value ?? 0;
      lines.push(`in ${names.get(node.id)}[${bits}]${value === 0 ? "" : ` = ${bits}'d${value}`}`);
    }
    const pushes = of((node) => node.type === "pushNode");
    if (pushes.length > 0) lines.push(`push ${pushes.map((node) => names.get(node.id)).join(", ")}`);
    for (const node of of((candidate) => candidate.type === "clockNode")) {
      lines.push(`clock ${names.get(node.id)} ${node.data.period ?? DEFAULT_PERIOD_MS}ms`);
    }
    const ticks = of((node) => node.type === "tickNode");
    if (ticks.length > 0) lines.push(`tick ${ticks.map((node) => names.get(node.id)).join(", ")}`);
  }

  const logic = of((node) => (node.type !== undefined && node.type in TYPE_TO_FN) || node.type === "customNode");
  if (lines.length > 0 && logic.length > 0) lines.push("");
  for (const node of logic) {
    const inputOf = (index: number) => incoming.get(node.id)?.get(index);

    if (node.type === "customNode") {
      const instance = instances.get(node.id);
      const outputs = outputNames.get(node.id);
      if (!instance || !outputs) continue;
      let port = 0;
      const args = instance.inputs.map((group) => {
        const refs = Array.from({ length: group.width }, () => referenceTo(inputOf(port++)));
        return together(refs);
      });
      lines.push(`${outputs.join(", ")} = ${instance.module}(${args.join(", ")})`);
      continue;
    }

    const fn = TYPE_TO_FN[node.type ?? ""];
    const spec = fn ? GATES[fn] : undefined;
    if (!fn || !spec) continue;
    const name = names.get(node.id) ?? "_";
    const args = Array.from({ length: spec.inputs }, (_, index) => referenceTo(inputOf(index)));

    if (fn === "not") lines.push(`${name} = not ${args[0]}`);
    else if (spec.outputs === 1 && INFIX.has(fn)) lines.push(`${name} = ${args[0]} ${fn} ${args[1]}`);
    else lines.push(`${(outputNames.get(node.id) ?? [name]).join(", ")} = ${fn}(${args.join(", ")})`);
  }

  const sinks = of((node) => node.type === "outputNode" || node.type === "busOutputNode");
  const wired = (node: Node<GateNodeProps>) => {
    const width = node.type === "busOutputNode" ? clampBits(node.data.bits) : 1;
    return together(Array.from({ length: width }, (_, index) => referenceTo(incoming.get(node.id)?.get(index))));
  };

  const head = lines.length;
  const plain: string[] = [];
  const flush = () => {
    if (plain.length > 0) lines.push(`out ${plain.splice(0).join(", ")}`);
  };
  for (const node of sinks) {
    const label = toIdentifier(node.data.label);
    const source = wired(node);
    const connected = source !== "_" && !/^[01]$/.test(source) && !source.startsWith("{");
    const sameName = connected && label === source;
    if (inModule) {
      // A module's outputs are the signals it defines, listed in its header.
      const name = sameName ? label : uniqueIn(used, label, `q${results.length + 1}`);
      if (!sameName) lines.push(`${name} = ${source}`);
      names.set(node.id, name);
    } else if (sameName) {
      plain.push(label);
    } else {
      flush();
      lines.push(`out ${uniqueIn(used, label, `q${lines.length}`)} = ${source}`);
    }
  }
  flush();
  if (head > 0 && lines.length > head) lines.splice(head, 0, "");

  if (inModule) {
    for (const group of groupColumns(terminals.outputs)) {
      const name = names.get(group.nodeId) ?? "_";
      results.push(group.width > 1 ? `${name}[${group.width}]` : name);
    }
  }

  return { lines, params, results };
}

/**
 * Writes a component as a module and returns its name. Components with the same structure share one module,
 * even when their nodes hold different states; nested components are written first so they exist when used.
 */
function moduleFor(definition: ComponentDefinition, registry: Registry): string {
  const key = structureKey(definition);
  const existing = registry.modules.get(key);
  if (existing) return existing.name;

  const name = uniqueIn(registry.names, toIdentifier(definition.name), "part");
  // Reserve the name first so a nested module cannot take it.
  const entry = { name, text: "" };
  registry.modules.set(key, entry);

  const body = writeScope(definition.nodes, definition.edges, "module", registry);
  const header = `module ${name}(${body.params.join(", ")})${body.results.length > 0 ? ` -> (${body.results.join(", ")})` : ""}`;
  const indented = body.lines.map((line) => (line === "" ? "" : `  ${line}`));
  entry.text = [header, ...indented, "end"].join("\n");
  registry.order.push(key);
  return name;
}

/** Writes a circuit as text in the language `parseCircuit` reads. */
export function circuitToText(nodes: Node<GateNodeProps>[], edges: Edge[]): DecompileResult {
  const registry: Registry = { modules: new Map(), order: [], names: new Set(Object.keys(GATES)), skipped: new Set() };
  const main = writeScope(nodes, edges, "main", registry);

  const sections = registry.order.flatMap((key) => {
    const text = registry.modules.get(key)?.text;
    return text ? [text] : [];
  });
  if (main.lines.length > 0) sections.push(main.lines.join("\n"));

  return { text: sections.length > 0 ? `${sections.join("\n\n")}\n` : "", skipped: [...registry.skipped] };
}
