/** A node of an expression. `col` is where it starts, for error messages. */
export type Expr =
  | { kind: "ref"; name: string; col: number }
  | { kind: "lit"; bits: boolean[]; col: number }
  | { kind: "concat"; parts: Expr[]; col: number }
  | { kind: "index"; base: Expr; hi: number; lo: number; col: number }
  | { kind: "not"; arg: Expr; col: number }
  | { kind: "bin"; op: string; left: Expr; right: Expr; col: number }
  | { kind: "call"; fn: string; args: Expr[]; col: number };

export interface NameItem {
  name: string;
  col: number;
  /** Bus width from `name[4]`. */
  width?: number;
}

export type Statement =
  | {
      kind: "decl";
      what: "in" | "push" | "clock" | "tick";
      items: NameItem[];
      period?: number;
      init?: { bits: boolean[]; col: number };
      line: number;
    }
  | { kind: "out"; items: NameItem[]; line: number }
  | { kind: "assign"; targets: NameItem[]; expr: Expr; exposed?: NameItem; line: number };

export interface ModuleDef {
  name: string;
  col: number;
  params: NameItem[];
  outputs: NameItem[];
  body: Statement[];
  line: number;
}
