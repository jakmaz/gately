import type { Edge, Node } from "@xyflow/react";
import { clampBits, valueToBits } from "./bits";
import { applyInputs, getTerminals } from "./terminals";
import type { ComponentDefinition, GateNodeProps } from "./types";

export { BUS_MAX_BITS, BUS_MIN_BITS, bitsToValue, clampBits, DEFAULT_BUS_BITS, valueToBits } from "./bits";

type IncomingEdge = {
  sourceId: string;
  sourceHandle: string | null;
  targetHandle: string | null;
};

type Evaluation = {
  state: boolean;
  inputs: boolean[];
  outputs: boolean[];
  /** For custom components: the inner circuit after this evaluation. */
  component?: ComponentDefinition;
};

const INPUT_COUNTS: Record<string, number> = {
  outputNode: 1,
  buffGate: 1,
  notGate: 1,
  andGate: 2,
  nandGate: 2,
  orGate: 2,
  norGate: 2,
  xorGate: 2,
  xnorGate: 2,
  xnor3Gate: 3,
  muxGate: 3,
  dmuxGate: 2,
  dffGate: 2,
  tffGate: 2,
  jkffGate: 3,
  dlatchGate: 2,
};

type Memory = { q: boolean; clock?: boolean };

/** Where each sequential gate takes its clock (or enable) from. */
const CLOCK_INPUT: Record<string, number> = { dffGate: 1, tffGate: 1, jkffGate: 2, dlatchGate: 1 };

const isSequential = (type: string | undefined) => type !== undefined && Object.hasOwn(CLOCK_INPUT, type);

/** Next stored state of a flip-flop or latch, given its inputs this pass. */
function nextMemory(type: string, inputs: boolean[], memory: Memory): Memory {
  const clock = Boolean(inputs[CLOCK_INPUT[type] ?? 0]);
  if (type === "dlatchGate") return { q: clock ? Boolean(inputs[0]) : memory.q, clock };

  // The first evaluation only records the clock level: starting with the clock high is not an edge.
  const rising = memory.clock !== undefined && clock && !memory.clock;
  if (!rising) return { q: memory.q, clock };

  switch (type) {
    case "dffGate":
      return { q: Boolean(inputs[0]), clock };
    case "tffGate":
      return { q: inputs[0] ? !memory.q : memory.q, clock };
    case "jkffGate": {
      const [j, k] = inputs;
      return { q: j && k ? !memory.q : j ? true : k ? false : memory.q, clock };
    }
    default:
      return { q: memory.q, clock };
  }
}

const SOURCE_NODE_TYPES = new Set(["toggleNode", "pushNode", "busInputNode", "clockNode", "tickNode", "constNode"]);

function parseHandleIndex(handle: string | null, prefix: "input" | "output") {
  if (!handle || handle === prefix) return 0;

  const rawIndex = handle.startsWith(`${prefix}-`) ? handle.slice(prefix.length + 1) : "";
  const index = Number.parseInt(rawIndex, 10);

  return Number.isFinite(index) && index >= 0 ? index : 0;
}

function getInputCount(node: Node<GateNodeProps>) {
  if (node.type === "busOutputNode") return clampBits(node.data.bits);
  if (node.type === "customNode")
    return node.data.component ? getTerminals(node.data.component.nodes).inputs.length : 0;
  if (!node.type) return 0;
  return INPUT_COUNTS[node.type] ?? 0;
}

function evaluateGate(nodeType: string | undefined, inputs: boolean[]): Evaluation {
  switch (nodeType) {
    case "andGate": {
      const state = inputs.every(Boolean);
      return { state, inputs, outputs: [state] };
    }

    case "orGate": {
      const state = inputs.some(Boolean);
      return { state, inputs, outputs: [state] };
    }

    case "notGate": {
      const state = !inputs[0];
      return { state, inputs, outputs: [state] };
    }

    case "busOutputNode": {
      const state = inputs.some(Boolean);
      return { state, inputs, outputs: [state] };
    }

    case "buffGate":
    case "outputNode": {
      const state = inputs[0] ?? false;
      return { state, inputs, outputs: [state] };
    }

    case "nandGate": {
      const state = !inputs.every(Boolean);
      return { state, inputs, outputs: [state] };
    }

    case "norGate": {
      const state = !inputs.some(Boolean);
      return { state, inputs, outputs: [state] };
    }

    case "xorGate": {
      const state = inputs.filter(Boolean).length % 2 === 1;
      return { state, inputs, outputs: [state] };
    }

    case "xnorGate":
    case "xnor3Gate": {
      const state = inputs.filter(Boolean).length % 2 === 0;
      return { state, inputs, outputs: [state] };
    }

    case "muxGate": {
      const [a, b, select] = inputs;
      const state = select ? b : a;
      return { state, inputs, outputs: [state] };
    }

    case "dmuxGate": {
      const [dataIn, select] = inputs;
      const outputs = [dataIn && !select, dataIn && select];
      return { state: outputs.some(Boolean), inputs, outputs };
    }

    default:
      return { state: false, inputs, outputs: [false] };
  }
}

function evaluateComponent(definition: ComponentDefinition | undefined, inputs: boolean[]): Evaluation {
  if (!definition) return { state: false, inputs, outputs: [false] };

  const terminals = getTerminals(definition.nodes);
  const inner = calculateNodeStates(applyInputs(definition.nodes, terminals.inputs, inputs), definition.edges);
  const byId = new Map(inner.map((node) => [node.id, node]));
  const outputs = terminals.outputs.map((column) => {
    const node = byId.get(column.nodeId);
    return column.bit === undefined ? (node?.data.state ?? false) : (node?.data.inputs?.[column.bit] ?? false);
  });

  return { state: outputs.some(Boolean), inputs, outputs, component: { ...definition, nodes: inner } };
}

// Feedback loops are resolved by re-evaluating the circuit, feeding each pass the previous outputs,
// until nothing changes. Circuits that never settle (an inverter wired to itself) stop at the limit.
const SETTLE_LIMIT = 64;

type Previous = Map<string, Evaluation>;

function evaluateCircuit(nodes: Node<GateNodeProps>[], edges: Edge[], previous: Previous, memory: Map<string, Memory>) {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const incomingByTarget = new Map<string, IncomingEdge[]>();
  const cache = new Map<string, Evaluation>();
  const visiting = new Set<string>();
  let usedFeedback = false;

  edges.forEach((edge) => {
    const incoming = incomingByTarget.get(edge.target) ?? [];
    incoming.push({
      sourceId: edge.source,
      sourceHandle: edge.sourceHandle ?? null,
      targetHandle: edge.targetHandle ?? null,
    });
    incomingByTarget.set(edge.target, incoming);
  });

  const evaluateNode = (nodeId: string): Evaluation => {
    const cached = cache.get(nodeId);
    if (cached) return cached;

    const node = nodeById.get(nodeId);
    if (!node) return { state: false, inputs: [], outputs: [false] };

    if (node.type === "busInputNode") {
      const outputs = valueToBits(node.data.value ?? 0, clampBits(node.data.bits));
      const evaluation = { state: outputs.some(Boolean), inputs: [], outputs };
      cache.set(nodeId, evaluation);
      return evaluation;
    }

    if (SOURCE_NODE_TYPES.has(node.type ?? "")) {
      const state = node.data.state;
      const evaluation = { state, inputs: [], outputs: [state] };
      cache.set(nodeId, evaluation);
      return evaluation;
    }

    if (isSequential(node.type)) {
      // Outputs come from the stored bit, not from this pass's inputs, so wires that loop back through
      // a flip-flop are not combinational feedback. Cache before reading inputs so such loops end here.
      const q = memory.get(nodeId)?.q ?? false;
      const outputs = [q, !q];
      cache.set(nodeId, { state: q, inputs: Array(getInputCount(node)).fill(false), outputs });
      const inputs = Array(getInputCount(node)).fill(false) as boolean[];
      for (const edge of incomingByTarget.get(nodeId) ?? []) {
        const source = evaluateNode(edge.sourceId);
        inputs[parseHandleIndex(edge.targetHandle, "input")] =
          source.outputs[parseHandleIndex(edge.sourceHandle, "output")] ?? false;
      }
      const evaluation = { state: q, inputs, outputs };
      cache.set(nodeId, evaluation);
      return evaluation;
    }

    if (visiting.has(nodeId)) {
      // A wire leads back into a gate that is still being evaluated: use what it output last time.
      usedFeedback = true;
      const inputCount = getInputCount(node);
      return previous.get(nodeId) ?? { state: false, inputs: Array(inputCount).fill(false), outputs: [false] };
    }

    visiting.add(nodeId);

    const inputs = Array(getInputCount(node)).fill(false) as boolean[];
    const incoming = incomingByTarget.get(nodeId) ?? [];

    incoming.forEach((edge) => {
      const source = evaluateNode(edge.sourceId);
      const inputIndex = parseHandleIndex(edge.targetHandle, "input");
      const outputIndex = parseHandleIndex(edge.sourceHandle, "output");
      inputs[inputIndex] = source.outputs[outputIndex] ?? false;
    });

    const evaluation =
      node.type === "customNode" ? evaluateComponent(node.data.component, inputs) : evaluateGate(node.type, inputs);
    visiting.delete(nodeId);
    cache.set(nodeId, evaluation);

    return evaluation;
  };

  nodes.forEach((node) => {
    evaluateNode(node.id);
  });

  return { results: cache, usedFeedback };
}

const sameEvaluations = (a: Previous, b: Previous) => {
  for (const [id, evaluation] of a) {
    const other = b.get(id);
    if (!other || evaluation.outputs.length !== other.outputs.length) return false;
    if (evaluation.outputs.some((value, index) => value !== other.outputs[index])) return false;
  }
  return true;
};

const sameMemory = (a: Map<string, Memory>, b: Map<string, Memory>) => {
  for (const [id, value] of a) {
    const other = b.get(id);
    if (!other || value.q !== other.q || value.clock !== other.clock) return false;
  }
  return true;
};

/**
 * Evaluates the circuit. Gates remember their last outputs (`data.outputs`), so a feedback loop
 * such as an SR latch keeps its state between calls, and flip-flops keep their bit in `data.memory`.
 *
 * Sequential gates update in steps: every gate reads the circuit as it was before a clock edge,
 * then the stored bits change together and the logic settles again. That is what lets a shift
 * register move one stage per clock and a counter feed its own output back safely.
 */
export function calculateNodeStates(nodes: Node<GateNodeProps>[], edges: Edge[]): Node<GateNodeProps>[] {
  let previous: Previous = new Map(
    nodes.map((node) => {
      const outputs = node.data.outputs ?? [node.data.state];
      return [node.id, { state: node.data.state, inputs: node.data.inputs ?? [], outputs }];
    }),
  );
  let memory = new Map<string, Memory>(
    nodes.filter((node) => isSequential(node.type)).map((node) => [node.id, node.data.memory ?? { q: false }]),
  );

  let results: Previous = new Map();
  for (let pass = 0; pass < SETTLE_LIMIT; pass++) {
    const evaluated = evaluateCircuit(nodes, edges, previous, memory);
    results = evaluated.results;

    const next = new Map<string, Memory>();
    for (const node of nodes) {
      if (!node.type || !isSequential(node.type)) continue;
      const inputs = results.get(node.id)?.inputs ?? [];
      next.set(node.id, nextMemory(node.type, inputs, memory.get(node.id) ?? { q: false }));
    }

    const memoryChanged = !sameMemory(memory, next);
    const outputsChanged = evaluated.usedFeedback && !sameEvaluations(previous, results);
    memory = next;
    previous = results;
    if (!memoryChanged && !outputsChanged) break;
  }

  return nodes.map((node) => {
    const evaluation = results.get(node.id) ?? { state: false, inputs: [], outputs: [false] };
    const stored = memory.get(node.id);

    return {
      ...node,
      data: {
        ...node.data,
        state: evaluation.state,
        inputs: evaluation.inputs,
        outputs: evaluation.outputs,
        ...(stored ? { memory: stored } : {}),
        ...(evaluation.component ? { component: evaluation.component } : {}),
      },
    };
  });
}

/**
 * True when the circuit can remember: a wire leads back into the gate it came from, or it contains
 * a flip-flop or latch, directly or inside a component.
 */
export function hasFeedback(nodes: Node<GateNodeProps>[], edges: Edge[]): boolean {
  const component = nodes.some(
    (node) => node.data.component && hasFeedback(node.data.component.nodes, node.data.component.edges),
  );
  if (component || nodes.some((node) => isSequential(node.type))) return true;

  const targets = new Map<string, string[]>();
  edges.forEach((edge) => {
    targets.set(edge.source, [...(targets.get(edge.source) ?? []), edge.target]);
  });

  const done = new Set<string>();
  const active = new Set<string>();
  const visit = (id: string): boolean => {
    if (active.has(id)) return true;
    if (done.has(id)) return false;
    active.add(id);
    const loops = (targets.get(id) ?? []).some(visit);
    active.delete(id);
    done.add(id);
    return loops;
  };

  return nodes.some((node) => visit(node.id));
}
