import type { Edge, Node } from "@xyflow/react";
import { bitsToValue, calculateNodeStates, clampBits, valueToBits } from "./simulator";
import type { GateNodeProps } from "./types";

const INPUT_NODE_TYPES = new Set(["toggleNode", "pushNode", "busInputNode"]);
const OUTPUT_NODE_TYPES = new Set(["outputNode", "busOutputNode"]);

export interface TruthRow {
  inputs: boolean[];
  outputs: boolean[];
}

/** One column of the table: a whole input or output node, or one bit of a bus node. */
export interface Column {
  nodeId: string;
  label: string;
  /** Position of the bit counted from the most significant one; absent for single-bit nodes. */
  bit?: number;
}

export interface Terminals {
  inputs: Column[];
  outputs: Column[];
}

export const columnKey = (column: Column) => `${column.nodeId}:${column.bit ?? ""}`;

const byPosition = (a: Node<GateNodeProps>, b: Node<GateNodeProps>) =>
  a.position.y - b.position.y || a.position.x - b.position.x;

function columnsOf(nodes: Node<GateNodeProps>[], types: Set<string>): Column[] {
  return nodes
    .filter((node) => types.has(node.type ?? ""))
    .sort(byPosition)
    .flatMap((node) => {
      if (node.type !== "busInputNode" && node.type !== "busOutputNode") {
        return [{ nodeId: node.id, label: node.data.label }];
      }
      const bits = clampBits(node.data.bits);
      return Array.from({ length: bits }, (_, bit) => ({
        nodeId: node.id,
        label: `${node.data.label}[${bits - 1 - bit}]`,
        bit,
      }));
    });
}

/** Inputs and outputs of a circuit, ordered top to bottom, then left to right. Bus nodes get one column per bit. */
export function getTerminals(nodes: Node<GateNodeProps>[]): Terminals {
  return { inputs: columnsOf(nodes, INPUT_NODE_TYPES), outputs: columnsOf(nodes, OUTPUT_NODE_TYPES) };
}

/** Sets the input nodes to the given values, one per input column. */
export function applyInputs(nodes: Node<GateNodeProps>[], inputs: Column[], values: boolean[]): Node<GateNodeProps>[] {
  const single = new Map<string, boolean>();
  const buses = new Map<string, boolean[]>();
  inputs.forEach((column, index) => {
    const value = values[index] ?? false;
    if (column.bit === undefined) single.set(column.nodeId, value);
    else buses.set(column.nodeId, [...(buses.get(column.nodeId) ?? []), value]);
  });

  return nodes.map((node) => {
    const state = single.get(node.id);
    if (state !== undefined) return { ...node, data: { ...node.data, state } };
    const bits = buses.get(node.id);
    if (bits) return { ...node, data: { ...node.data, state: bits.some(Boolean), value: bitsToValue(bits) } };
    return node;
  });
}

const inputValue = (node: Node<GateNodeProps> | undefined, bit: number | undefined) => {
  if (!node) return false;
  if (bit === undefined) return node.data.state;
  return valueToBits(node.data.value ?? 0, clampBits(node.data.bits))[bit] ?? false;
};

/** Evaluates every input combination. The first input is the most significant bit, so rows count up in binary. */
export function computeRows(nodes: Node<GateNodeProps>[], edges: Edge[], terminals: Terminals): TruthRow[] {
  const { inputs, outputs } = terminals;
  const total = 2 ** inputs.length;
  const rows: TruthRow[] = [];

  // Start every gate from a cleared state so rows do not depend on what the circuit last did.
  const cleared = nodes.map((node) =>
    INPUT_NODE_TYPES.has(node.type ?? "")
      ? node
      : { ...node, data: { ...node.data, state: false, inputs: undefined, outputs: undefined } },
  );

  for (let i = 0; i < total; i++) {
    const values = inputs.map((_, index) => Math.floor(i / 2 ** (inputs.length - 1 - index)) % 2 === 1);
    const calculated = new Map(
      calculateNodeStates(applyInputs(cleared, inputs, values), edges).map((node) => [node.id, node]),
    );

    rows.push({
      inputs: values,
      outputs: outputs.map((column) => {
        const node = calculated.get(column.nodeId);
        if (column.bit === undefined) return node?.data.state ?? false;
        return node?.data.inputs?.[column.bit] ?? false;
      }),
    });
  }

  return rows;
}

/** Index of the row matching the current states of the inputs. */
export function getActiveRowIndex(nodes: Node<GateNodeProps>[], inputs: Column[]): number {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return inputs.reduce((index, column) => index * 2 + Number(inputValue(byId.get(column.nodeId), column.bit)), 0);
}

interface Implicant {
  value: number;
  /** Bits set here are "don't care". */
  mask: number;
}

const popcount = (n: number) => {
  let count = 0;
  for (let rest = n; rest > 0; rest >>= 1) count += rest & 1;
  return count;
};

/** Quine-McCluskey: all prime implicants of the given minterms. */
function findPrimeImplicants(minterms: number[]): Implicant[] {
  const key = (implicant: Implicant) => `${implicant.value}:${implicant.mask}`;
  let current = new Map<string, Implicant>(minterms.map((value) => [key({ value, mask: 0 }), { value, mask: 0 }]));
  const primes = new Map<string, Implicant>();

  while (current.size > 0) {
    const terms = [...current.values()];
    const combined = new Set<string>();
    const next = new Map<string, Implicant>();

    const groups = new Map<string, Implicant[]>();
    for (const term of terms) {
      const groupKey = `${term.mask}:${popcount(term.value)}`;
      groups.set(groupKey, [...(groups.get(groupKey) ?? []), term]);
    }

    for (const term of terms) {
      const neighbours = groups.get(`${term.mask}:${popcount(term.value) + 1}`) ?? [];
      for (const other of neighbours) {
        const diff = term.value ^ other.value;
        if (diff === 0 || (diff & (diff - 1)) !== 0) continue;
        const merged = { value: term.value & other.value, mask: term.mask | diff };
        next.set(key(merged), merged);
        combined.add(key(term));
        combined.add(key(other));
      }
    }

    for (const term of terms) {
      if (!combined.has(key(term))) primes.set(key(term), term);
    }
    current = next;
  }

  return [...primes.values()];
}

const covers = (implicant: Implicant, minterm: number) => (minterm & ~implicant.mask) === implicant.value;

/** Smallest practical set of prime implicants covering every minterm: essential ones first, then greedy. */
function selectCover(primes: Implicant[], minterms: number[]): Implicant[] {
  const chosen = new Set<Implicant>();
  let remaining = new Set(minterms);

  for (const minterm of minterms) {
    const candidates = primes.filter((prime) => covers(prime, minterm));
    const [only] = candidates;
    if (candidates.length === 1 && only) chosen.add(only);
  }
  remaining = new Set([...remaining].filter((m) => ![...chosen].some((prime) => covers(prime, m))));

  while (remaining.size > 0) {
    let best: Implicant | undefined;
    let bestCount = 0;
    for (const prime of primes) {
      if (chosen.has(prime)) continue;
      const count = [...remaining].filter((m) => covers(prime, m)).length;
      if (count > bestCount) {
        best = prime;
        bestCount = count;
      }
    }
    if (!best) break;
    chosen.add(best);
    remaining = new Set([...remaining].filter((m) => !covers(best, m)));
  }

  return [...chosen];
}

/**
 * Minimized sum-of-products expression for one output column.
 * `names[0]` is the most significant bit, matching the row order of `computeRows`.
 */
export function minimizeExpression(rows: TruthRow[], outputIndex: number, names: string[]): string {
  const minterms = rows.flatMap((row, index) => (row.outputs[outputIndex] ? [index] : []));
  if (minterms.length === 0) return "0";
  if (minterms.length === rows.length) return "1";

  const count = names.length;
  const terms = selectCover(findPrimeImplicants(minterms), minterms).map((implicant) => {
    const literals = names.flatMap((name, position) => {
      const bit = 1 << (count - 1 - position);
      if (implicant.mask & bit) return [];
      return [implicant.value & bit ? name : `¬${name}`];
    });
    return literals.join(" · ");
  });

  return terms.sort().join(" + ");
}

const bit = (value: boolean) => (value ? "1" : "0");

const csvCell = (value: string) => (/[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);

export function toCsv(inputLabels: string[], outputLabels: string[], rows: TruthRow[]): string {
  const lines = [[...inputLabels, ...outputLabels].map(csvCell).join(",")];
  for (const row of rows) lines.push([...row.inputs, ...row.outputs].map(bit).join(","));
  return `${lines.join("\n")}\n`;
}

export function toMarkdown(inputLabels: string[], outputLabels: string[], rows: TruthRow[]): string {
  const labels = [...inputLabels, ...outputLabels];
  const lines = [`| ${labels.join(" | ")} |`, `| ${labels.map(() => ":-:").join(" | ")} |`];
  for (const row of rows) lines.push(`| ${[...row.inputs, ...row.outputs].map(bit).join(" | ")} |`);
  return `${lines.join("\n")}\n`;
}
