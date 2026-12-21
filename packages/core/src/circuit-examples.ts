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
    name: "Full adder",
    code: `# A module is a reusable part. This one is built from two half adders.
module half_adder(a, b) -> (sum, carry)
  sum = a xor b
  carry = a and b
end

module full_adder(a, b, cin) -> (sum, cout)
  s1, c1 = half_adder(a, b)
  sum, c2 = half_adder(s1, cin)
  cout = c1 or c2
end

in a, b, cin
s, c = full_adder(a, b, cin)
out s, c
`,
  },
  {
    name: "4-bit adder",
    code: `# Buses are written a[4]. Click the bits on the inputs to add numbers.
module half_adder(a, b) -> (sum, carry)
  sum = a xor b
  carry = a and b
end

module full_adder(a, b, cin) -> (sum, cout)
  s1, c1 = half_adder(a, b)
  sum, c2 = half_adder(s1, cin)
  cout = c1 or c2
end

in a[4], b[4]
s0, c0 = full_adder(a[0], b[0], 0)
s1, c1 = full_adder(a[1], b[1], c0)
s2, c2 = full_adder(a[2], b[2], c1)
s3, c3 = full_adder(a[3], b[3], c2)
out sum = {s3, s2, s1, s0}
out carry = c3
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
  {
    name: "4-bit register",
    code: `# On every rising clock edge the register copies d. Change d, then watch q.
in d[4]
clock clk 1hz
q <= d on clk
out q
`,
  },
];
