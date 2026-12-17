import type { DishRun } from "@repo/forms/schema";

/**
 * Turns a plain arithmetic expression into the per-dish Python a dish run needs.
 */

export type DishFormulaErrorCode =
  /** Nothing to translate. */
  | "empty"
  /** A character outside the small grammar. */
  | "badCharacter"
  /** A name that is neither a measurement nor an earlier calculation. */
  | "unknownName"
  /** Python dunder access, which the engine rejects outright. */
  | "dunder"
  /** No measurement or calculation referenced, so the result is not per-dish. */
  | "noReferences";

export type DishFormulaResult =
  | { ok: true; formula: string }
  | { ok: false; code: DishFormulaErrorCode; name?: string };

/** `values['id']` for a measurement, or the bare name of another calculation. */
export type SeriesLookup = (name: string) => string | undefined;

type Token =
  | { kind: "name"; text: string }
  | { kind: "number"; text: string }
  | { kind: "op"; text: string };

const NAME = /^[A-Za-z_][A-Za-z0-9_]*/;
const NUMBER = /^\d+(?:\.\d+)?/;
const OPERATORS = new Set(["+", "-", "*", "/", "(", ")"]);

function tokenize(
  expression: string,
): { ok: true; tokens: Token[] } | { ok: false; code: DishFormulaErrorCode } {
  const tokens: Token[] = [];
  let rest = expression;
  while (rest.length > 0) {
    if (/^\s/.test(rest)) {
      rest = rest.slice(1);
      continue;
    }
    const name = NAME.exec(rest);
    if (name) {
      tokens.push({ kind: "name", text: name[0] });
      rest = rest.slice(name[0].length);
      continue;
    }
    const number = NUMBER.exec(rest);
    if (number) {
      tokens.push({ kind: "number", text: number[0] });
      rest = rest.slice(number[0].length);
      continue;
    }
    const char = rest[0] as string;
    if (OPERATORS.has(char)) {
      tokens.push({ kind: "op", text: char });
      rest = rest.slice(1);
      continue;
    }
    return { ok: false, code: "badCharacter" };
  }
  return { ok: true, tokens };
}

// The Python for one per-dish calculation, or why the expression was rejected.
export function generateDishFormula(
  expression: string,
  series: SeriesLookup,
): DishFormulaResult {
  if (expression.trim() === "") return { ok: false, code: "empty" };
  if (expression.includes("__")) return { ok: false, code: "dunder" };

  const lexed = tokenize(expression);
  if (!lexed.ok) return { ok: false, code: lexed.code };

  // One loop variable per distinct referenced name, in first-seen order, so the
  // generated code reads in the same order the author wrote it.
  const variables = new Map<string, string>();
  const sources: string[] = [];
  const divisors = new Set<string>();

  for (const [index, token] of lexed.tokens.entries()) {
    if (token.kind !== "name") continue;
    const source = series(token.text);
    if (source === undefined) {
      return { ok: false, code: "unknownName", name: token.text };
    }
    if (!variables.has(token.text)) {
      variables.set(token.text, `v${variables.size}`);
      sources.push(source);
    }
    // A bare name immediately after `/` is a divisor, and a zero there would
    // abort the whole calculate run just as a `None` would.
    if (lexed.tokens[index - 1]?.text === "/") {
      divisors.add(variables.get(token.text) as string);
    }
  }

  if (variables.size === 0) return { ok: false, code: "noReferences" };

  const body = lexed.tokens
    .map((token) => (token.kind === "name" ? variables.get(token.text) : token.text))
    .join(" ");

  const names = [...variables.values()];
  const guards = [
    ...names.map((variable) => `${variable} is not None`),
    ...[...divisors].map((variable) => `${variable} != 0`),
  ];

  // A single series iterates directly; `zip` of one list would yield tuples.
  const iteration =
    names.length === 1
      ? `for ${names[0]} in ${sources[0]}`
      : `for ${names.join(", ")} in zip(${sources.join(", ")})`;

  return {
    ok: true,
    formula: `[${body} if ${guards.join(" and ")} else None ${iteration}]`,
  };
}

/* ------------------------------------------------------------------ *
 * The reported values
 * ------------------------------------------------------------------ */

/** Name of the calculation holding the accepted pair's 0-based dish indexes. */
export const ACCEPTED_PAIR_CALC = "accepted_pair";

/** Name of the calculation reporting `target`'s averaged value. */
export function finalCalcName(target: string): string {
  return `final_${target}`;
}

/** One tolerance rule, with its series already resolved to an expression. */
export interface PairRuleSource {
  /** `values['B']` for a measurement, or a bare calculation name. */
  series: string;
  limit: number;
  decimals?: number;
}

/**
 * Default dish rounding. The epsilon guards decimal midpoints such as 1.005
 * against binary floating-point error in both JS and generated Python.
 */
export function roundHalfAway(value: number, decimals?: number): number {
  if (decimals === undefined) return value;
  const factor = 10 ** decimals;
  return (Math.sign(value) * Math.floor(Math.abs(value) * factor + 0.5 + 1e-9)) / factor;
}

function rounded(
  expression: string,
  decimals?: number,
  rounding?: DishRun["rounding"],
): string {
  if (decimals === undefined) return expression;
  if (rounding === "excel") return `excel_round(${expression}, ${decimals})`;
  if (rounding === "half-even") return `round(${expression}, ${decimals})`;
  const factor = `10**${decimals}`;
  return `math.copysign(math.floor(abs(${expression}) * ${factor} + 0.5 + 1e-9) / ${factor}, ${expression})`;
}

/** Local names the generated accepted_pair formula assigns or loops over. */
const GENERATED_LOCALS = ["pairs", "ok", "p"];

/** Names the calculation engine provides to every formula. */
const ENGINE_NAMES = [
  "round", "excel_round", "abs", "min", "max", "sum", "len", "zip", "mean", "median", "stdev",
  "math", "values", "result",
];

/** Python 3.12 `keyword.kwlist`. */
const PYTHON_KEYWORDS = [
  "False", "None", "True", "and", "as", "assert", "async", "await", "break", "class",
  "continue", "def", "del", "elif", "else", "except", "finally", "for", "from", "global",
  "if", "import", "in", "is", "lambda", "nonlocal", "not", "or", "pass", "raise",
  "return", "try", "while", "with", "yield",
];

const RESERVED_DISH_NAMES = new Set([...GENERATED_LOCALS, ...ENGINE_NAMES, ...PYTHON_KEYWORDS]);

/** A calculation name that would shadow or break the generated Python. */
export function isReservedDishName(name: string): boolean {
  return RESERVED_DISH_NAMES.has(name);
}

function pairCandidates(maxDishes: number): string {
  const pairs: string[] = [];
  for (let b = 1; b < maxDishes; b += 1) {
    for (let a = 0; a < b; a += 1) pairs.push(`(${a}, ${b})`);
  }
  return `pairs = [${pairs.join(", ")}]`;
}

function comparisonSource(rule: PairRuleSource, rounding?: DishRun["rounding"]) {
  const rawA = `${rule.series}[p[0]]`;
  const rawB = `${rule.series}[p[1]]`;
  const valueA = rounded(rawA, rule.decimals, rounding);
  const valueB = rounded(rawB, rule.decimals, rounding);
  return {
    valueA,
    valueB,
    difference: rounded(`abs(${valueA} - ${valueB})`, rule.decimals, rounding),
    measured: `p[1] < len(${rule.series}) and ${rawA} is not None and ${rawB} is not None`,
  };
}

// The lab needs the exact readings and differences used by the pair formula.
export function generateComparisonFormula(
  rule: PairRuleSource,
  maxDishes: number,
  rounding?: DishRun["rounding"],
): string {
  const { valueA, valueB, difference, measured } = comparisonSource(rule, rounding);
  return `${pairCandidates(maxDishes)}\n[[${valueA}, ${valueB}, ${difference}] if ${measured} else None for p in pairs]`;
}

/**
 * Python finding the first pair of dishes that agrees on every rule, as
 * `[a, b]` 0-based indexes, or `None` when no pair does.
 */
export function generateAcceptedPairFormula(
  rules: readonly PairRuleSource[],
  maxDishes: number,
  rounding?: DishRun["rounding"],
): string {
  const conditions = rules.map((rule) => {
    const { difference, measured } = comparisonSource(rule, rounding);
    return `${measured} and ${difference} <= ${rule.limit}`;
  });

  return [
    pairCandidates(maxDishes),
    `ok = [p for p in pairs if ${conditions.join(" and ")}]`,
    `[ok[0][0], ok[0][1]] if ok else None`,
  ].join("\n");
}

// Python averaging `series` over the accepted pair, the reported result.
export function generateFinalFormula(
  series: string,
  decimals?: number,
  { rounding, roundBeforeAveraging }: Pick<DishRun, "rounding" | "roundBeforeAveraging"> = {},
): string {
  const first = `${series}[${ACCEPTED_PAIR_CALC}[0]]`;
  const second = `${series}[${ACCEPTED_PAIR_CALC}[1]]`;
  const readingDecimals = roundBeforeAveraging ? decimals : undefined;
  const mean = `(${rounded(first, readingDecimals, rounding)} + ${rounded(second, readingDecimals, rounding)}) / 2`;
  return `${rounded(mean, decimals, rounding)} if ${ACCEPTED_PAIR_CALC} else None`;
}
