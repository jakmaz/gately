import type { Edge, Node } from "@xyflow/react";
import { calculateNodeStates } from "./simulator";
import type { GateNodeProps } from "./types";

const INPUT_NODE_TYPES = new Set(["toggleNode", "pushNode"]);

export interface TruthRow {
  inputs: boolean[];
  outputs: boolean[];
}

export interface Terminals {
  inputs: Node<GateNodeProps>[];
  outputs: Node<GateNodeProps>[];
}

const byPosition = (a: Node<GateNodeProps>, b: Node<GateNodeProps>) =>
  a.position.y - b.position.y || a.position.x - b.position.x;

/** Inputs (toggle and push) and outputs of a circuit, ordered top to bottom, then left to right. */
export function getTerminals(nodes: Node<GateNodeProps>[]): Terminals {
  return {
    inputs: nodes.filter((node) => INPUT_NODE_TYPES.has(node.type ?? "")).sort(byPosition),
    outputs: nodes.filter((node) => node.type === "outputNode").sort(byPosition),
  };
}

/** Evaluates every input combination. The first input is the most significant bit, so rows count up in binary. */
export function computeRows(nodes: Node<GateNodeProps>[], edges: Edge[], terminals: Terminals): TruthRow[] {
  const { inputs, outputs } = terminals;
  const total = 2 ** inputs.length;
  const rows: TruthRow[] = [];

  for (let i = 0; i < total; i++) {
    const values = inputs.map((_, index) => Math.floor(i / 2 ** (inputs.length - 1 - index)) % 2 === 1);
    const overrides = new Map(inputs.map((node, index) => [node.id, values[index]]));
    // Start every gate from a cleared state so rows do not depend on what the circuit last did.
    const testNodes = nodes.map((node) => {
      const override = overrides.get(node.id);
      if (override !== undefined) return { ...node, data: { ...node.data, state: override } };
      return { ...node, data: { ...node.data, state: false, inputs: undefined, outputs: undefined } };
    });
    const calculated = new Map(calculateNodeStates(testNodes, edges).map((node) => [node.id, node.data.state]));

    rows.push({ inputs: values, outputs: outputs.map((node) => calculated.get(node.id) ?? false) });
  }

  return rows;
}

/** Index of the row matching the current states of the inputs. */
export function getActiveRowIndex(inputs: Node<GateNodeProps>[]): number {
  return inputs.reduce((index, node) => index * 2 + Number(node.data.state), 0);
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
