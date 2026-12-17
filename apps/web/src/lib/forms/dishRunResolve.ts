import type { AnswerValue, ExperimentTemplate } from "@repo/forms";

import type {
  CalculationDryRunRequest,
  CalculationDryRunResponse,
} from "@/lib/calculations/types";
import { templateToCalculationDryRun } from "@/lib/experiment/templates";
import {
  activeDishCount,
  normalizeDishColumns,
  readDishGroup,
  touchedDishes,
} from "@/lib/forms/dishColumns";
import {
  ACCEPTED_PAIR_CALC,
  finalCalcName,
  generateComparisonFormula,
} from "@/lib/forms/dishFormula";
import {
  type DishRunIssue,
  type DishRunState,
  evaluateDishRun,
  type ReportedValue,
  type ResolvedRule,
} from "@/lib/forms/dishRun";

/**
 * Runs the template's formulas and answers the engine's report. Injected rather
 * than imported so this module stays environment-free: the calculation engine
 * is Pyodide in a sandboxed iframe (`lib/calculations`), which only exists in
 * the browser.
 */
export type DishRunEvaluator = (
  request: CalculationDryRunRequest,
) => Promise<CalculationDryRunResponse>;

/**
 * Decide a dish run: evaluate the per-dish series with the real calculation
 * engine, then turn its decision into the lab panel's state.
 *
 * The engine is the same one that computes the results stored on finish, so the
 * figures this panel shows are the figures the certificate prints.
 */
export async function resolveDishRun(
  template: ExperimentTemplate,
  values: Record<string, AnswerValue>,
  evaluate: DishRunEvaluator,
): Promise<DishRunState> {
  const dishRun = template.labForm.dishRun;
  // No rules at all reads as INACTIVE, which is what a non-dish template is
  if (!dishRun || dishRun.rules.length === 0) {
    return evaluateDishRun({ rules: [], activeDishCount: 0, maxDishes: 2 });
  }

  const limits = dishRun.rules.map((rule) => ({
    target: rule.target,
    label: rule.label,
    limit: rule.limit.value,
    decimals: rule.decimals,
  }));

  const group = readDishGroup(template.labForm);
  const issues: DishRunIssue[] = [];
  if (!group) {
    issues.push({ code: "groupMissing" });
  } else if (dishRun.maxDishes > group.count) {
    issues.push({
      code: "maxDishesAboveCount",
      expected: group.count,
      actual: dishRun.maxDishes,
    });
  }

  // Use the same dish columns as the preview and finish evaluations.
  const normalized = normalizeDishColumns(template.labForm, values);
  const dishes = group ? activeDishCount(group, normalized) : 0;

  if (issues.length > 0 || !group) {
    return evaluateDishRun({
      rules: limits.map((rule) => ({ ...rule, result: undefined })),
      activeDishCount: dishes,
      maxDishes: dishRun.maxDishes,
      issues,
    });
  }

  const request = templateToCalculationDryRun(template, normalized);
  const hasFinals = (dishRun.finals ?? []).length > 0;
  // Older frozen templates use Python's round() without declaring a mode.
  const acceptedFormula = template.calculations[ACCEPTED_PAIR_CALC]?.formula ?? "";
  const rounding = dishRun.rounding ?? (/\bround\(/.test(acceptedFormula) ? "half-even" : undefined);
  const comparisonNames = limits.map((rule, index) => {
    if (rule.decimals === undefined || dishes < 2) return;
    // Legacy rules-only methods have no generated report decision to reconcile.
    if (!hasFinals && dishRun.rounding === undefined) return;
    const calculation = Object.hasOwn(template.calculations, rule.target);
    if (!calculation && !group.childIds.includes(rule.target)) return;
    const series = calculation ? rule.target : `values['${rule.target}']`;
    // This name is only used by the dry run and cannot shadow a Python variable.
    const name = `dish-comparison:${index}`;
    request.calculations[name] = {
      formula: generateComparisonFormula(
        { ...rule, series },
        Math.min(dishes, dishRun.maxDishes),
        rounding,
      ),
    };
    return name;
  });
  const response = await evaluate(request);

  const rules: ResolvedRule[] = limits.map((rule, index) => {
    const comparison = response.calculations[comparisonNames[index] ?? ""];
    const comparisons = comparison?.status === "ok" && Array.isArray(comparison.result)
      ? comparison.result.map(comparisonResult)
      : undefined;
    const outcome = response.calculations[rule.target];
    if (!outcome) {
      // A comparison may name a measurement rather than a calculation
      const column = response.values[rule.target];
      if (Array.isArray(column)) return { ...rule, result: column, comparisons };
      return { ...rule, result: undefined };
    }
    if (outcome.status === "ok") return { ...rule, result: outcome.result, comparisons };
    if (outcome.status === "skipped") {
      return { ...rule, result: Array.from({ length: dishes }, () => null) };
    }
    return {
      ...rule,
      result: undefined,
      error: outcome.error?.message ?? `${rule.target} failed to evaluate`,
    };
  });

  const reported: ReportedValue[] = (dishRun.finals ?? []).map((target) => {
    const calculation = finalCalcName(target);
    const outcome = response.calculations[calculation];
    const value =
      outcome?.status === "ok" && typeof outcome.result === "number" && Number.isFinite(outcome.result)
        ? outcome.result
        : null;
    return {
      target,
      label: dishRun.rules.find((rule) => rule.target === target)?.label ?? target,
      calculation,
      value,
    };
  });

  const decision = response.calculations[ACCEPTED_PAIR_CALC];
  const pair = decision?.status === "ok" ? decision.result : null;
  const acceptedPair: [number, number] | null = Array.isArray(pair) &&
    pair.length === 2 && pair.every(Number.isInteger)
    ? [pair[0] + 1, pair[1] + 1]
    : null;
  if (hasFinals && !decision) {
    issues.push({ code: "targetMissing", target: ACCEPTED_PAIR_CALC });
  } else if (decision?.status === "error") {
    issues.push({
      code: "targetError",
      target: ACCEPTED_PAIR_CALC,
      detail: decision.error?.message,
    });
  }

  return evaluateDishRun({
    rules,
    reported,
    acceptedPair: hasFinals ? acceptedPair : undefined,
    activeDishCount: dishes,
    maxDishes: dishRun.maxDishes,
    dishTouched: touchedDishes(group, normalized),
    issues,
  });
}

function comparisonResult(value: unknown): [number, number, number] | null {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)
    ? [value[0], value[1], value[2]]
    : null;
}
