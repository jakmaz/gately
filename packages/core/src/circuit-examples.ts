/** Starting points for the code panel. */
export const CIRCUIT_EXAMPLES: { name: string; code: string }[] = [
  {
    name: "Half adder",
    code: `# Half adder: adds two bits
in a, b
sum   = a xor b
carry = a and b
out sum, carry
`,
  },
  {
    name: "SR latch",
    code: `# SR latch from two NOR gates. Pulse s to set, r to reset.
in s, r
q  = nor(r, qn)
qn = nor(s, q)
out q, qn
`,
  },
  {
    name: "Divide by 2",
    code: `# Q flips on every rising edge, so it runs at half the clock speed
clock clk 2hz
q, qn = dff(qn, clk)
out q
`,
  },
  {
    name: "2-bit counter",
    code: `# Ripple counter: counts 0, 1, 2, 3 and wraps around. Watch the outputs.
clock clk 2hz
b0, b0n = dff(b0n, clk)
b1, b1n = dff(b1n, b0n)
out b0, b1
`,
  },
  {
    name: "Shift register",
    code: `# Data moves one stage on every clock edge
in d
clock clk 1hz
a, an = dff(d, clk)
b, bn = dff(a, clk)
c, cn = dff(b, clk)
out a, b, c
`,
  },
];
