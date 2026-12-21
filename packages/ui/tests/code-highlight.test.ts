import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { highlightLine } from "../src/components/simulator/code-highlight";

const kinds = (line: string) =>
  highlightLine(line)
    .filter((token) => token.kind !== "space")
    .map((token) => [token.text, token.kind]);

describe("highlightLine", () => {
  it("gives the line back when the pieces are joined", () => {
    for (const line of [
      "in a, b[4] = 4'd5",
      "  sum = a xor b # add",
      "q, qn = dff(d, clk)",
      "q <= d on clk",
      "module half_adder(a, b) -> (sum, carry)",
      "out y = {a[1:0], a[3:2]}",
      "y = a @ b",
      "",
    ]) {
      assert.equal(
        highlightLine(line)
          .map((token) => token.text)
          .join(""),
        line,
      );
    }
  });

  it("colors keywords, operators, gates, numbers and comments", () => {
    assert.deepEqual(kinds("in x, y"), [
      ["in", "keyword"],
      ["x", "name"],
      [",", "punctuation"],
      ["y", "name"],
    ]);
    assert.deepEqual(kinds("s = a xor b"), [
      ["s", "name"],
      ["=", "punctuation"],
      ["a", "name"],
      ["xor", "operator"],
      ["b", "name"],
    ]);
    assert.deepEqual(kinds("q = dff(d, clk)").slice(2, 4), [
      ["dff", "gate"],
      ["(", "punctuation"],
    ]);
    assert.deepEqual(kinds("y = 4'b0101"), [
      ["y", "name"],
      ["=", "punctuation"],
      ["4'b0101", "number"],
    ]);
    assert.deepEqual(kinds("a # note"), [
      ["a", "name"],
      ["# note", "comment"],
    ]);
    assert.deepEqual(kinds("// note"), [["// note", "comment"]]);
  });

  it("only treats a gate name as a gate when it is called", () => {
    assert.deepEqual(kinds("mux = 1")[0], ["mux", "name"]);
    assert.deepEqual(kinds("y = mux(a, b, s)")[2], ["mux", "gate"]);
  });

  it("is not fooled by keywords inside longer names", () => {
    assert.deepEqual(kinds("input_a = endpoint")[0], ["input_a", "name"]);
    assert.deepEqual(kinds("x = endpoint")[2], ["endpoint", "name"]);
  });

  it("is case-insensitive for keywords and operators, like the language", () => {
    assert.deepEqual(kinds("IN a")[0], ["IN", "keyword"]);
    assert.deepEqual(kinds("y = a AND b")[3], ["AND", "operator"]);
  });

  it("reports 1-based columns", () => {
    const tokens = highlightLine("in a");
    assert.deepEqual(
      tokens.map((token) => token.col),
      [1, 3, 4],
    );
  });
});
