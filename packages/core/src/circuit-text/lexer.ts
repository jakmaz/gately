export interface Token {
  kind: "ident" | "number" | "symbol";
  text: string;
  line: number;
  /** 1-based column of the first character. */
  col: number;
}

export class SyntaxFailure extends Error {
  constructor(
    message: string,
    readonly line: number,
    readonly col?: number,
  ) {
    super(message);
  }
}

// Whitespace | name | number (also 4'b0101, 0xFF, 2hz) | symbol | anything else (an error)
const PATTERN =
  /\s+|([A-Za-z_][A-Za-z0-9_]*)|([0-9][0-9A-Za-z_']*(?:\.[0-9][0-9A-Za-z_]*)?)|(<=|->|[(),=!~&|^[\]{}:])|(.)/y;

/** Splits one line into tokens. Comments start with # or //. */
export function tokenize(source: string, line: number): Token[] {
  const comment = source.search(/#|\/\//);
  const text = comment === -1 ? source : source.slice(0, comment);
  const tokens: Token[] = [];
  PATTERN.lastIndex = 0;

  for (let match = PATTERN.exec(text); match !== null; match = PATTERN.exec(text)) {
    const col = PATTERN.lastIndex - match[0].length + 1;
    if (match[1]) tokens.push({ kind: "ident", text: match[1], line, col });
    else if (match[2]) tokens.push({ kind: "number", text: match[2], line, col });
    else if (match[3]) tokens.push({ kind: "symbol", text: match[3], line, col });
    else if (match[4]) throw new SyntaxFailure(`Unexpected character "${match[4]}"`, line, col);
    if (PATTERN.lastIndex >= text.length) break;
  }
  return tokens;
}
