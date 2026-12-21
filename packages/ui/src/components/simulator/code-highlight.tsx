import { cn } from "@gately/core/utils";
import type { ReactNode } from "react";

export type HighlightKind = "comment" | "keyword" | "operator" | "gate" | "number" | "punctuation" | "name" | "space";

export interface HighlightToken {
  text: string;
  kind: HighlightKind;
  /** 1-based column of the first character. */
  col: number;
}

const KEYWORDS = "module|end|input|in|output|out|push|clock|tick|on";
const OPERATORS = "and|or|xor|nand|nor|xnor|not";
const GATES = "buf|mux|dmux|dff|tff|jkff|dlatch|xnor3";

// Comment | keyword | operator word | gate call | number | name | symbol | space | anything else
const PATTERN = new RegExp(
  [
    "(#.*|//.*)",
    `\\b(${KEYWORDS})\\b`,
    `\\b(${OPERATORS})\\b`,
    `\\b(${GATES})(?=\\s*\\()`,
    "(\\d[0-9A-Za-z_']*(?:\\.\\d[0-9A-Za-z_]*)?)",
    "([A-Za-z_][A-Za-z0-9_]*)",
    "(<=|->|[(),=!~&|^[\\]{}:])",
    "(\\s+)",
    "(.)",
  ].join("|"),
  "gi",
);

const KINDS: HighlightKind[] = [
  "comment",
  "keyword",
  "operator",
  "gate",
  "number",
  "name",
  "punctuation",
  "space",
  "name",
];

/** Splits one line of circuit text into colored pieces. Concatenating the pieces gives the line back. */
export function highlightLine(line: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  PATTERN.lastIndex = 0;
  for (let match = PATTERN.exec(line); match !== null; match = PATTERN.exec(line)) {
    const index = match.findIndex((group, position) => position > 0 && group !== undefined);
    const kind = KINDS[index - 1] ?? "name";
    tokens.push({ text: match[0], kind, col: match.index + 1 });
    if (match[0] === "") PATTERN.lastIndex += 1;
  }
  return tokens;
}

const STYLES: Record<HighlightKind, string> = {
  comment: "text-muted-foreground italic",
  keyword: "text-primary font-medium",
  operator: "text-primary",
  gate: "text-primary",
  number: "text-signal-high",
  punctuation: "text-muted-foreground",
  name: "text-foreground",
  space: "",
};

/** Draws circuit text with colors, and a wavy underline where a line has an error. */
export function HighlightedCode({ text, errors }: { text: string; errors: { line: number; column?: number }[] }) {
  const lines = text.split("\n");
  const at = new Map<number, Set<number>>();
  for (const error of errors) {
    if (error.column === undefined) continue;
    at.set(error.line, (at.get(error.line) ?? new Set()).add(error.column));
  }

  const rendered: ReactNode[] = lines
    .map((line, index) => ({ number: index + 1, line }))
    .map(({ number, line }) => {
      const columns = at.get(number);
      return (
        <div key={number} className="min-h-5">
          {highlightLine(line).map((token) => (
            <span
              key={token.col}
              className={cn(
                STYLES[token.kind],
                columns?.has(token.col) && "underline decoration-destructive decoration-wavy underline-offset-4",
              )}
            >
              {token.text}
            </span>
          ))}
        </div>
      );
    });
  return <>{rendered}</>;
}
