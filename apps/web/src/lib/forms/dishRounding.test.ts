import type { FormDoc } from "@repo/forms";
import { loadPyodide } from "pyodide";
import { beforeAll, describe, expect, it } from "vitest";

import { compileDishCalculations } from "@/lib/builder";
import { ENGINE_SOURCE } from "@/lib/calculations/engineSource";

import { generateAcceptedPairFormula, generateFinalFormula, roundHalfAway } from "./dishFormula";

describe("roundHalfAway", () => {
  it.each([
    [0.25, 1, 0.3],
    [0.35, 1, 0.4],
    [2.5, 0, 3],
    [-2.5, 0, -3],
    [0.125, 2, 0.13],
    [1.005, 2, 1.01],
    [1.115, 2, 1.12],
  ])("rounds %s to %s decimals as %s", (value, decimals, expected) => {
    expect(roundHalfAway(value, decimals)).toBe(expected);
  });

  it("does not round when no decimals are set", () => {
    expect(roundHalfAway(0.123456)).toBe(0.123456);
  });
});

describe("generated Python rounding", () => {
  it("does not use Python's half-to-even round()", () => {
    const rules = [{ series: "values['B']", limit: 0.05, decimals: 1 }];
    expect(generateAcceptedPairFormula(rules, 3)).not.toContain("round(");
    expect(generateAcceptedPairFormula(rules, 3)).toContain("math.copysign(math.floor(");
    expect(generateFinalFormula("values['B']", 0)).not.toContain("round(");
  });
});

const labForm = (decimals: number): FormDoc =>
  ({
    name: "Lab",
    questions: [
      {
        id: "dishes",
        type: "repeatable-group",
        label: "Dish",
        config: {
          count: 2,
          itemLabel: "Dish",
          questions: [{ id: "B", type: "number", label: "B" }],
        },
      },
    ],
    dishRun: {
      group: "dishes",
      maxDishes: 2,
      rules: [{ target: "B", label: "B", limit: { kind: "absolute", value: 0.05 }, decimals }],
      finals: ["B"],
      calculations: [],
    },
  }) as FormDoc;

let dryRunJson: (body: string) => string;

beforeAll(async () => {
  const pyodide = await loadPyodide();
  pyodide.runPython(ENGINE_SOURCE);
  dryRunJson = pyodide.globals.get("dry_run_json");
}, 60_000);

// The engine runs the generated formulas; the panel's JS rounding must give the same answer.
describe("panel and engine agree", () => {
  it.each([
    [[0.25, 0.3], 1],
    [[2.5, 2.5], 0],
    [[0.125, 0.125], 2],
    [[1.005, 1.015], 2],
    [[-2.5, -2.5], 0],
  ])("dishes %j at %s decimals", (dishes, decimals) => {
    const lab = labForm(decimals);
    const { generated, issues } = compileDishCalculations(lab);
    expect(issues).toEqual([]);
    const { report } = JSON.parse(
      dryRunJson(
        JSON.stringify({
          clientForm: { name: "Client", questions: [] },
          labForm: lab,
          calculations: generated,
          values: { B: dishes },
        }),
      ),
    );
    const [a, b] = dishes as [number, number];
    const agrees =
      roundHalfAway(Math.abs(roundHalfAway(a, decimals) - roundHalfAway(b, decimals)), decimals) <=
      0.05;
    expect(report.calculations.accepted_pair.result).toEqual(agrees ? [0, 1] : null);
    expect(report.calculations.final_B.result).toBe(
      agrees ? roundHalfAway((a + b) / 2, decimals) : null,
    );
  });

  it("prints 3 for 2.5 and 2.5 at 0 decimals, and 0.13 for 0.125 at 2", () => {
    const run = (value: number, decimals: number) => {
      const lab = labForm(decimals);
      const { report } = JSON.parse(
        dryRunJson(
          JSON.stringify({
            clientForm: { name: "Client", questions: [] },
            labForm: lab,
            calculations: compileDishCalculations(lab).generated,
            values: { B: [value, value] },
          }),
        ),
      );
      return report.calculations.final_B.result;
    };
    expect(run(2.5, 0)).toBe(3);
    expect(run(0.125, 2)).toBe(0.13);
  });
});
