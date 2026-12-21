/** The gates the language can write, by the name used in calls such as `mux(a, b, s)`. */
export interface GateSpec {
  type: string;
  inputs: number;
  outputs: number;
  /** Inputs that are always a single bit, shared by every bit of a bus: clocks, enables and selects. */
  scalarInputs: number[];
  /** Names of the pins, used in error messages. */
  pins: string[];
}

const spec = (type: string, pins: string[], outputs = 1, scalarInputs: number[] = []): GateSpec => ({
  type,
  inputs: pins.length,
  outputs,
  scalarInputs,
  pins,
});

export const GATES: Record<string, GateSpec> = {
  not: spec("notGate", ["input"]),
  buf: spec("buffGate", ["input"]),
  and: spec("andGate", ["first input", "second input"]),
  or: spec("orGate", ["first input", "second input"]),
  nand: spec("nandGate", ["first input", "second input"]),
  nor: spec("norGate", ["first input", "second input"]),
  xor: spec("xorGate", ["first input", "second input"]),
  xnor: spec("xnorGate", ["first input", "second input"]),
  xnor3: spec("xnor3Gate", ["first input", "second input", "third input"]),
  mux: spec("muxGate", ["a", "b", "select"], 1, [2]),
  dmux: spec("dmuxGate", ["data", "select"], 2, [1]),
  dff: spec("dffGate", ["D", "clock"], 2, [1]),
  tff: spec("tffGate", ["T", "clock"], 2, [1]),
  jkff: spec("jkffGate", ["J", "K", "clock"], 2, [2]),
  dlatch: spec("dlatchGate", ["D", "enable"], 2, [1]),
};

/** Calls with more than two arguments are chained: and(a, b, c) is and(and(a, b), c). */
export const CHAINABLE = new Set(["and", "or", "xor"]);

export const TYPE_TO_FN: Record<string, string> = Object.fromEntries(
  Object.entries(GATES).map(([fn, gate]) => [gate.type, fn]),
);

export const KEYWORDS = new Set(["in", "input", "push", "clock", "tick", "out", "output", "module", "end"]);
export const OPERATOR_WORDS = new Set(["and", "or", "xor", "nand", "nor", "xnor", "not"]);

export const isReserved = (name: string) => KEYWORDS.has(name.toLowerCase()) || OPERATOR_WORDS.has(name.toLowerCase());

/** Buses are as wide as the bus nodes allow. */
export const MIN_BUS_BITS = 2;
export const MAX_BUS_BITS = 8;

export const MIN_PERIOD_MS = 50;
export const MAX_PERIOD_MS = 10_000;
export const DEFAULT_PERIOD_MS = 1000;
