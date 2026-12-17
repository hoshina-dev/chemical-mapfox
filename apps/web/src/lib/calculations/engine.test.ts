import { type ExperimentTemplate, localDateString } from "@repo/forms";
import { loadPyodide } from "pyodide";
import { beforeAll, describe, expect, it } from "vitest";

import { compileDishCalculations } from "@/lib/builder";
import type { CalculationDryRunResponse } from "@/lib/calculations/types";
import { resolveDishRun } from "@/lib/forms/dishRunResolve";
import { printableResults } from "@/lib/report/reportTable";
import { inspectFormulas } from "@/lib/staff/formulas";

import { ENGINE_SOURCE } from "./engineSource";

// Expected outputs were captured from the retired Python experiment-manager-poc's
// POST /api/calculations/evaluate for the same bodies.

interface EngineOutput {
  report: CalculationDryRunResponse;
  values: string;
  calculations: string;
}

let dryRunJson: (body: string) => string;

beforeAll(async () => {
  const pyodide = await loadPyodide();
  pyodide.runPython(ENGINE_SOURCE);
  dryRunJson = pyodide.globals.get("dry_run_json");
}, 60_000);

function run(body: unknown): EngineOutput {
  return JSON.parse(dryRunJson(typeof body === "string" ? body : JSON.stringify(body)));
}

const labForm = {
  name: "Lab",
  questions: [
    {
      id: "g",
      type: "repeatable-group",
      label: "G",
      config: {
        count: 3,
        questions: [{ id: "r", type: "number", label: "R", config: { default: 2 } }],
      },
    },
    { id: "d", type: "number", label: "D", config: { default: 4 } },
    { id: "plain", type: "number", label: "P", default: 7 },
  ],
};

function draft(calculations: Record<string, string>, values: Record<string, unknown> = {}) {
  return {
    clientForm: { name: "Client", questions: [] },
    labForm,
    calculations: Object.fromEntries(
      Object.entries(calculations).map(([name, formula]) => [name, { formula }]),
    ),
    values,
  };
}

function outcomes(body: unknown) {
  return run(body).report.calculations;
}

const worksheet: ExperimentTemplate["labForm"] = {
  name: "Total moisture",
  questions: [{
    id: "dishes",
    type: "repeatable-group",
    label: "Dish",
    config: {
      count: 4,
      questions: [
        { id: "dish_mass", type: "number", label: "Dish and lid (g)" },
        { id: "sample_mass", type: "number", label: "Sample (g)" },
        { id: "after_mass", type: "number", label: "Mass after drying (g)" },
      ],
    },
  }],
  dishRun: {
    group: "dishes",
    maxDishes: 4,
    rules: [{ target: "wtrx", label: "Total moisture", limit: { kind: "absolute", value: 0.3 }, decimals: 1 }],
    calculations: [{ name: "wtrx", expression: "(dish_mass + sample_mass - after_mass) / sample_mass * 100" }],
    finals: ["wtrx"],
    rounding: "excel",
    roundBeforeAveraging: true,
  },
};

describe("worksheet dish results", () => {
  it.each([
    [8.5, 8.3, 8.5, 8.3, 8.4],
    [13.3, 13.1, 13.3, 13.1, 13.2],
    [14.5, 14.2, 14.5, 14.2, 14.4],
    [14.5, 14.1, 14.5, 14.1, null],
    [8.25, 8.25, 8.3, 8.3, 8.3],
    [8.25, 8.6, 8.3, 8.6, 8.5],
    [8.46, 8.36, 8.5, 8.4, 8.5],
  ])("reads %s and %s, reports %s/%s → %s", async (first, second, roundedA, roundedB, final) => {
    const { generated, issues } = compileDishCalculations(worksheet);
    const template: ExperimentTemplate = {
      clientForm: { name: "Client", questions: [] },
      labForm: worksheet,
      calculations: generated,
    };
    expect(issues).toEqual([]);
    expect(inspectFormulas(template)).toEqual([]);

    const values = { dish_mass: [200, 200], sample_mass: [100, 100], after_mass: [300 - first, 300 - second] };
    const engine = run({ ...template, values });
    const pair = final === null ? null : [0, 1];
    const persisted = JSON.parse(engine.calculations);
    expect(persisted.accepted_pair.result).toEqual(pair);
    expect(persisted.final_wtrx.result).toBe(final);
    expect(printableResults(template)).toEqual(["final_wtrx"]);

    const lab = await resolveDishRun(template, values, async (request) => run(request).report);
    expect(lab.phase).toBe(final === null ? "AWAITING_NEXT_DISH" : "DONE");
    expect(lab.acceptedPair).toEqual(final === null ? null : [1, 2]);
    expect(lab.pairs[0]?.rules[0]).toMatchObject({ valueA: roundedA, valueB: roundedB });
    expect(lab.reported[0]?.value).toBe(final);
  });

  it("keeps the rounding of frozen templates saved with Python round()", async () => {
    const labForm = {
      ...worksheet,
      dishRun: { ...worksheet.dishRun!, rounding: undefined, roundBeforeAveraging: undefined },
    };
    const { generated } = compileDishCalculations({
      ...labForm,
      dishRun: { ...labForm.dishRun, rounding: "half-even" },
    });
    const template = {
      clientForm: { name: "Client", questions: [] },
      labForm,
      calculations: generated,
    };
    const values = { dish_mass: [200, 200], sample_mass: [100, 100], after_mass: [291.75, 291.75] };
    const lab = await resolveDishRun(template, values, async (request) => run(request).report);
    expect(lab.pairs[0]?.rules[0]).toMatchObject({ valueA: 8.2, valueB: 8.2 });
    expect(lab.reported[0]?.value).toBe(8.2);
  });

  it("can round comparison readings while averaging the raw pair", () => {
    const labForm = {
      ...worksheet,
      dishRun: { ...worksheet.dishRun!, roundBeforeAveraging: false },
    };
    const { generated } = compileDishCalculations(labForm);
    const values = { dish_mass: [200, 200], sample_mass: [100, 100], after_mass: [291.54, 291.64] };
    expect(outcomes({ labForm, calculations: generated, values }).final_wtrx?.result).toBe(8.4);
  });
});

describe("calculation engine", () => {
  it("runs on CPython 3.12, like the backend", () => {
    const py = outcomes(draft({ comp: "[v * 2 for v in values['r']]" }));
    // Reading `values` inside a comprehension needs PEP 709 inlining (3.12+).
    expect(py.comp).toMatchObject({ status: "ok", result: [4, 4, 4] });
  });

  it("evaluates in dependency order, not declaration order", () => {
    const { report } = run(draft({ scaled: "base * 10", base: "2 + 3" }));
    expect(report.order).toEqual(["base", "scaled"]);
    expect(Object.keys(report.calculations)).toEqual(["scaled", "base"]);
    expect(report.calculations.scaled).toMatchObject({ status: "ok", result: 50 });
  });

  it("fills question defaults and coerces numeric strings", () => {
    const { report } = run(
      draft(
        { sum_r: "sum(values['r'])", d2: "values['d'] * 2", s: "values['s'] * 2", f: "values['f'] + 1", p: "values['plain']" },
        { s: "21", f: "1.5" },
      ),
    );
    expect(report.values).toEqual({ s: 21, f: 1.5, r: [2, 2, 2], d: 4, plain: 7 });
    expect(report.calculations.sum_r?.result).toBe(6);
    expect(report.calculations.d2?.result).toBe(8);
    expect(report.calculations.s?.result).toBe(42);
    expect(report.calculations.f?.result).toBe(2.5);
    expect(report.calculations.p?.result).toBe(7);
  });

  it("resolves a date default of today to the local date", () => {
    const { report } = run({
      clientForm: {
        name: "Client",
        questions: [{ id: "on", type: "date", label: "On", config: { default: "today" } }],
      },
      labForm: {
        name: "Lab",
        questions: [
          {
            id: "runs",
            type: "repeatable-group",
            label: "Runs",
            config: {
              count: 2,
              questions: [{ id: "run_on", type: "date", label: "Run", config: { default: "today" } }],
            },
          },
        ],
      },
      calculations: { on2: { formula: "values['on']" } },
      values: {},
    });
    const today = localDateString();
    expect(report.values).toEqual({ on: today, run_on: [today, today] });
    expect(report.calculations.on2?.result).toBe(localDateString());
  });

  it("reports each failure kind with the backend's message", () => {
    const calcs = outcomes(
      draft({
        zero: "1 / 0",
        undef: "foo + 1",
        missing: "values['nope']",
        syntax: "1 +",
        dunder: "values.__class__",
        runtime: "stdev([1])",
        inf: "1e308 * 10",
        imp: "import os",
      }),
    );
    expect(calcs.zero?.error).toEqual({ kind: "zero_division", message: "Division by zero in 'zero'", names: [] });
    expect(calcs.undef?.error).toEqual({
      kind: "undefined_name",
      message: "Undefined variable in 'undef': name 'foo' is not defined",
      names: ["foo"],
    });
    expect(calcs.missing?.error).toEqual({
      kind: "missing_value",
      message: "Missing value in 'missing': no answer for 'nope'",
      names: ["nope"],
    });
    expect(calcs.syntax?.error?.message).toBe("Calculation error in 'syntax': invalid syntax (<unknown>, line 1)");
    expect(calcs.dunder?.error?.message).toBe("Invalid expression in 'dunder': dunder access not allowed");
    expect(calcs.runtime?.error?.message).toBe("Calculation error in 'runtime': stdev requires at least two data points");
    expect(calcs.inf?.error).toMatchObject({ kind: "non_finite", message: "Non-finite result in 'inf' (got inf)" });
    expect(calcs.imp?.error?.message).toBe("Calculation error in 'imp': __import__ not found");
  });

  it("skips formulas that depend on a failure and lists missing answers", () => {
    const { report } = run(draft({ broken: "values['nope'] + 1", downstream: "broken * 2" }));
    expect(report.calculations.downstream).toMatchObject({
      status: "skipped",
      error: {
        kind: "dependency_failed",
        message: "Not evaluated — depends on broken, which did not produce a result",
        names: ["broken"],
      },
    });
    expect(report.missing_values).toEqual(["nope"]);
  });

  it("reports a cycle against every member", () => {
    const calcs = outcomes(draft({ a: "b + 1", b: "a + 1" }));
    expect(calcs.a?.error).toEqual({
      kind: "circular",
      message: "Circular dependency among calculations: a, b",
      names: ["b"],
    });
    expect(calcs.b?.error?.names).toEqual(["a"]);
  });

  it("supports multi-line formulas and an assigned result", () => {
    const calcs = outcomes(
      draft({ last: "x = values['d'] * 2\nx + 1", assigned: "x = 3\nresult = x * 2", none: "x = 3" }),
    );
    expect(calcs.last?.result).toBe(9);
    expect(calcs.assigned?.result).toBe(6);
    expect(calcs.none).toMatchObject({ status: "ok", result: null });
  });

  it("serializes results the way the backend's pydantic does", () => {
    const calcs = outcomes(
      draft({
        tuple: "(1, 2)",
        set: "{1, 2}",
        zip: "zip([1], [2])",
        intKey: "{1: 2}",
        boolKey: "{True: 3}",
        nested: "{'a': (1, 2), 'b': {3}}",
        bytes: "b'ab'",
        complex: "1+2j",
        module: "math",
      }),
    );
    expect(calcs.tuple?.result).toEqual([1, 2]);
    expect(calcs.set?.result).toEqual([1, 2]);
    expect(calcs.zip?.result).toEqual([[1, 2]]);
    expect(calcs.intKey?.result).toEqual({ "1": 2 });
    expect(calcs.boolKey?.result).toEqual({ true: 3 });
    expect(calcs.nested?.result).toEqual({ a: [1, 2], b: [3] });
    expect(calcs.bytes?.result).toBe("ab");
    expect(calcs.complex?.result).toBe("1+2j");
    // The backend fails the whole request here; the engine blames the formula.
    expect(calcs.module).toMatchObject({
      status: "error",
      error: { kind: "runtime", message: "Calculation error in 'module': a module result can't be saved" },
    });
  });

  it("reports a non-finite answer as null instead of failing the run", () => {
    const { report } = run(draft({ ok: "values['d'] * 2" }, { note: "NaN", far: ["inf", "1"] }));
    expect(report.values).toMatchObject({ note: null, far: [null, 1] });
    expect(report.calculations.ok?.result).toBe(8);
  });

  it("does not let one run's formula change shared objects for the next", () => {
    run(draft({ tamper: "math.pi = 3\nmath.extra = 1\nmean.memo = 42\n1" }));
    const calcs = outcomes(draft({ pi: "math.pi", extra: "math.extra", memo: "mean.memo" }));
    expect(calcs.pi?.result).toBe(Math.PI);
    expect(calcs.extra?.error?.message).toBe(
      "Calculation error in 'extra': module 'math' has no attribute 'extra'",
    );
    expect(calcs.memo?.error?.message).toBe(
      "Calculation error in 'memo': 'function' object has no attribute 'memo'",
    );
  });

  it("reports the given answers when a formula mutates values", () => {
    const { report } = run(
      draft({ m: "values['a'] = []\nvalues['a'].append(values['a'])\n1" }, { a: 1 }),
    );
    expect(report.calculations.m?.result).toBe(1);
    expect(report.values).toMatchObject({ a: 1 });
  });

  it("reports the given answers when a formula rebinds values", () => {
    const { report } = run(draft({ m: "values = [1, 2, 3]\nmean(values)" }, { a: 1 }));
    expect(report.calculations.m?.result).toBe(2);
    expect(report.values).toMatchObject({ a: 1 });
  });

  it("rejects frame and private attributes that escape the sandbox", () => {
    const escape =
      "L = []\ng = (x[0].gi_frame.f_back.f_builtins for x in [L])\nL.append(g)\n[*g][0]";
    const calcs = outcomes(draft({ escape, private: "math._x", ok: "math.sqrt(4)" }));
    expect(calcs.escape?.error?.kind).toBe("forbidden_attribute");
    expect(calcs.escape?.error?.message).toMatch(/^Invalid expression in 'escape': attribute '\w+' not allowed$/);
    expect(calcs.private?.error?.kind).toBe("forbidden_attribute");
    const pattern = "o = zip.mro()[1]\nmatch values:\n    case o(gi_frame=f):\n        f\n1";
    expect(outcomes(draft({ pattern })).pattern?.error?.message).toBe(
      "Invalid expression in 'pattern': attribute 'gi_frame' not allowed",
    );
    // Python normalizes identifiers (NFKC), so a fullwidth "＿" is still "_".
    const unicode = outcomes(draft({ u: "mean._\uff3fglobals_\uff3f" })).u;
    expect(unicode?.error?.kind).toBe("forbidden_attribute");
    expect(calcs.ok?.result).toBe(2);
  });

  it("reports a self-referential result against its formula", () => {
    const calcs = outcomes(draft({ loop: "a = []\na.append(a)\na", ok: "1" }));
    expect(calcs.loop).toMatchObject({
      status: "error",
      error: { message: "Calculation error in 'loop': a list result can't be saved" },
    });
    expect(calcs.ok?.result).toBe(1);
  });

  it("reports question ids used more than once", () => {
    const { report } = run({
      clientForm: { name: "C", questions: [{ id: "a", type: "number", label: "A" }] },
      labForm: { name: "L", questions: [{ id: "a", type: "number", label: "A" }] },
      calculations: { x: { formula: "values['a']" } },
      values: { a: 3 },
    });
    expect(report.duplicate_question_ids).toEqual(["a"]);
  });

  it("reads a stored experiment and keeps Python's floats in what it saves", () => {
    const stored = `{"id":"e1","clientForm":{"name":"C","questions":[]},"labForm":${JSON.stringify(labForm)},"calculations":{"twice":{"formula":"values['x'] * 2","result":""},"bad":"1 / 0"},"values":{"x":10.0}}`;
    const out = run(stored);
    expect(out.values).toBe('{"x": 10.0, "r": [2, 2, 2], "d": 4, "plain": 7}');
    expect(out.calculations).toBe('{"twice": {"formula": "values[\'x\'] * 2", "result": 20.0}}');
  });
});
