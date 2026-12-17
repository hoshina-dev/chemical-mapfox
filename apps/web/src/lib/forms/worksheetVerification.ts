import { FormAnswers } from "@repo/forms";
import { z } from "zod";

const decision = z.enum(["accept", "repeat"]);
const reading = z.number().nullable();
const readings = z.record(z.string(), z.array(reading));
const finals = z.record(z.string(), reading);

export const worksheetCasesSchema = z.array(z.object({
  name: z.string().trim().min(1).max(120),
  values: FormAnswers.describe("Answers keyed by question ID. Use a column array for each repeatable dish field, ordered by dish number."),
  expected: z.object({
    readings: readings.describe("Expected readings used for the comparison, keyed by tolerance rule target and ordered by dish number."),
    decision: decision.describe("Expected decision for the measured dishes. Use repeat when no pair meets all tolerances."),
    finals: finals.describe("Expected report values keyed by generated final_<target> calculation name. Use null for each result on a repeat."),
  }),
})).min(1).max(20);

export type WorksheetCase = z.infer<typeof worksheetCasesSchema>[number];

const pair = z.tuple([z.number().int().positive(), z.number().int().positive()]);

export const worksheetResultsSchema = z.array(z.object({
  readings,
  decision: decision.nullable(),
  finals,
  labPair: pair.nullable(),
  enginePair: pair.nullable(),
  errors: z.array(z.string().max(500)).max(20),
})).max(20);

export type WorksheetActual = z.infer<typeof worksheetResultsSchema>[number];
export type WorksheetExpected = WorksheetCase["expected"];

export interface WorksheetComparison {
  name: string;
  expected: WorksheetExpected;
  actual: WorksheetActual;
  matches: boolean;
}

function equals<T>(left: T[], right: T[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

export function compareWorksheetCase(
  example: WorksheetCase,
  actual: WorksheetActual,
): WorksheetComparison {
  const { name, expected } = example;
  const matches = actual.errors.length === 0 &&
    expected.decision === actual.decision &&
    (expected.decision === "accept") === (actual.labPair !== null) &&
    equals(actual.labPair ?? [], actual.enginePair ?? []) &&
    Object.entries(expected.readings).every(([key, values]) =>
      equals(values, actual.readings[key] ?? [])) &&
    Object.entries(expected.finals).every(([key, value]) =>
      Object.hasOwn(actual.finals, key) && value === actual.finals[key]);
  return { name, expected, actual, matches };
}
