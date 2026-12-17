import type {
  ExperimentTemplate,
  FormDoc,
  NestedQuestion,
  Question,
  QuestionType,
} from "@repo/forms";

import { readDishGroup } from "@/lib/forms/dishColumns";
import {
  ACCEPTED_PAIR_CALC,
  finalCalcName,
  generateAcceptedPairFormula,
  generateDishFormula,
  generateFinalFormula,
  isReservedDishName,
} from "@/lib/forms/dishFormula";

export interface CalcEntry {
  name: string;
  formula: string;
}

export interface TemplateMeta {
  title: string;
  description?: string;
}

export interface FormDraft {
  title: string;
  description?: string;
  clientForm: FormDoc;
  labForm: FormDoc;
  calculations: CalcEntry[];
}

/** Loosely-typed translator so callers can pass a scoped `useTranslations("builder")`. */
export type TranslateFn = (key: string, values?: Record<string, unknown>) => string;

/** Maps each `QuestionType` to its leaf key under `builder.questionTypes`. */
const QUESTION_TYPE_MESSAGE_KEYS: Record<QuestionType, string> = {
  string: "string",
  textarea: "textarea",
  password: "password",
  number: "number",
  "select-string": "selectString",
  "select-number": "selectNumber",
  "multi-select": "multiSelect",
  radio: "radio",
  "checkbox-group": "checkboxGroup",
  boolean: "boolean",
  segmented: "segmented",
  slider: "slider",
  rating: "rating",
  color: "color",
  date: "date",
  time: "time",
  datetime: "datetime",
  tags: "tags",
  "repeatable-group": "repeatableGroup",
};

export const QUESTION_TYPE_VALUES = Object.keys(
  QUESTION_TYPE_MESSAGE_KEYS,
) as QuestionType[];

export const NESTED_QUESTION_TYPE_VALUES = QUESTION_TYPE_VALUES.filter(
  (value) => value !== "repeatable-group",
);

/** Translate a question type into its display label (`builder.questionTypes.*`). */
export function getQuestionTypeLabel(t: TranslateFn, type: QuestionType): string {
  return t(`questionTypes.${QUESTION_TYPE_MESSAGE_KEYS[type]}`);
}

export function getQuestionTypeOptions(
  t: TranslateFn,
): { value: QuestionType; label: string }[] {
  return QUESTION_TYPE_VALUES.map((value) => ({
    value,
    label: getQuestionTypeLabel(t, value),
  }));
}

export function getNestedQuestionTypeOptions(
  t: TranslateFn,
): { value: QuestionType; label: string }[] {
  return NESTED_QUESTION_TYPE_VALUES.map((value) => ({
    value,
    label: getQuestionTypeLabel(t, value),
  }));
}

export function emptyDraft(): FormDraft {
  return {
    title: "Untitled Form",
    description: "",
    clientForm: { name: "", description: "", questions: [] },
    labForm: { name: "Lab form", description: "", questions: [] },
    calculations: [],
  };
}

// Names owned by the dish run, whose formulas are generated, not hand-written
function dishCalculationNames(labForm: FormDoc): Set<string> {
  const dishRun = labForm.dishRun;
  const names = new Set<string>();
  for (const entry of dishRun?.calculations ?? []) {
    const trimmed = entry.name.trim();
    if (trimmed) names.add(trimmed);
  }
  if ((dishRun?.finals ?? []).length > 0) names.add(ACCEPTED_PAIR_CALC);
  for (const target of dishRun?.finals ?? []) names.add(finalCalcName(target));
  return names;
}

// The builder keeps incomplete drafts editable. MCP reports issues before saving.
export function compileDishCalculations(
  labForm: FormDoc,
  additionalSeries: readonly string[] = [],
) {
  const issues: string[] = [];
  const generated: ExperimentTemplate["calculations"] = {};
  const { dishRun } = labForm;
  if (!dishRun) return { generated, issues };
  // maxDishes must be a whole number from 2 (a pair to compare) to 20 (pair
  // generation grows quadratically).
  if (!Number.isInteger(dishRun.maxDishes) || dishRun.maxDishes < 2 || dishRun.maxDishes > 20) {
    return { generated, issues: ["A dish run allows a whole number of dishes from 2 to 20."] };
  }
  const group = readDishGroup(labForm);
  if (!group) {
    issues.push(`Dish group '${dishRun.group}' must name a lab repeatable group.`);
  } else if (dishRun.maxDishes > group.count) {
    issues.push(`Dish group '${group.groupId}' must repeat at least maxDishes (${dishRun.maxDishes}) times.`);
  }
  const measurements = new Set(group?.childIds);
  const seen = new Set<string>();
  const seriesOf = (name: string): string | undefined => {
    if (measurements.has(name)) return `values['${name}']`;
    return Object.hasOwn(generated, name) ? name : undefined;
  };
  for (const entry of dishRun.calculations ?? []) {
    const name = entry.name.trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || name.includes("__") || seen.has(name)) {
      issues.push(`Dish calculation '${entry.name}' needs a unique identifier.`);
      continue;
    }
    // A name that reuses a measurement ID or a generated result name (accepted_pair,
    // final_*) would collide downstream — reject it rather than generate the clash.
    if (measurements.has(name) || name === ACCEPTED_PAIR_CALC || name.startsWith("final_")) {
      issues.push(`Dish calculation '${name}' must not reuse a measurement ID or a generated result name.`);
      continue;
    }
    // Names the generated Python itself uses (pairs, ok, p), the engine's builtins and
    // Python keywords would break or shadow the generated formulas.
    if (isReservedDishName(name)) {
      issues.push(`Dish calculation '${name}' is a reserved name (Python keyword, engine builtin or generated variable); choose another.`);
      continue;
    }
    seen.add(name);
    const result = generateDishFormula(entry.expression, seriesOf);
    if (result.ok) {
      generated[name] = { formula: result.formula };
    } else {
      const detail = result.code === "unknownName" ? ` Unknown ID '${result.name}'.` : "";
      issues.push(`Dish calculation '${name}' requires plain arithmetic over measurement IDs or earlier dish calculations.${detail}`);
    }
  }

  const finals = dishRun.finals ?? [];
  const resolveSeries = (name: string) =>
    seriesOf(name) ?? (additionalSeries.includes(name) ? name : undefined);

  const ruleSources = dishRun.rules.flatMap((rule) => {
    const series = resolveSeries(rule.target);
    if (series === undefined || rule.limit.value < 0) {
      issues.push(`Dish rule '${rule.target}' needs a per-dish measurement or calculation and a nonnegative limit.`);
      return [];
    }
    return [{ series, limit: rule.limit.value, decimals: rule.decimals }];
  });

  if (finals.length > 0 && dishRun.rules.length === 0) {
    issues.push("Add a dish tolerance rule before choosing a value to report.");
  }
  if (finals.length === 0 && dishRun.rules.length > 0) {
    issues.push("Choose a value to report, or the dish tolerance rules produce no accepted pair.");
  }
  for (const target of finals) {
    if (resolveSeries(target) === undefined) {
      issues.push(`Dish report target '${target}' must name a per-dish measurement or calculation.`);
    }
  }
  if (ruleSources.length > 0 && finals.length > 0) {
    generated[ACCEPTED_PAIR_CALC] = {
      formula: generateAcceptedPairFormula(ruleSources, dishRun.maxDishes, dishRun.rounding),
    };
    for (const target of finals) {
      const series = resolveSeries(target);
      if (series === undefined) continue;
      // Report at the precision the tolerance for this quantity is stated in,
      // when there is one, so the certificate matches the comparison.
      const decimals = dishRun.rules.find((rule) => rule.target === target)
        ?.decimals;
      generated[finalCalcName(target)] = {
        formula: generateFinalFormula(series, decimals, dishRun),
      };
    }
  }
  return { generated, issues };
}

export function toDraft(
  meta: TemplateMeta,
  template: ExperimentTemplate,
): FormDraft {
  const owned = dishCalculationNames(template.labForm);
  return {
    title: meta.title,
    description: meta.description,
    clientForm: template.clientForm,
    labForm: template.labForm,
    // Dish formulas are edited as expressions in the dish-run panel, so they
    // must not also appear as raw-Python rows in the calculations list
    calculations: Object.entries(template.calculations)
      .filter(([name]) => !owned.has(name))
      .map(([name, { formula }]) => ({ name, formula })),
  };
}

export function fromDraft(draft: FormDraft): {
  meta: TemplateMeta;
  template: ExperimentTemplate;
} {
  const calculations: ExperimentTemplate["calculations"] = {};
  for (const { name, formula } of draft.calculations) {
    const trimmed = name.trim();
    if (trimmed) calculations[trimmed] = { formula };
  }
  // Generated last, so a dish calculation always wins over a stale hand-written
  // entry of the same name.
  Object.assign(calculations, compileDishCalculations(draft.labForm).generated);
  return {
    meta: { title: draft.title, description: draft.description },
    template: {
      clientForm: draft.clientForm,
      labForm: draft.labForm,
      calculations,
    },
  };
}

interface QuestionBase {
  id: string;
  label: string;
  description?: string;
  required?: boolean;
}

export function makeQuestion(
  type: QuestionType,
  base?: Partial<QuestionBase>,
): Question {
  const common: QuestionBase = {
    id: base?.id ?? "",
    label: base?.label ?? "",
    description: base?.description,
    required: base?.required,
  };
  switch (type) {
    case "string":
      return { ...common, type: "string", config: {} };
    case "textarea":
      return { ...common, type: "textarea", config: {} };
    case "password":
      return { ...common, type: "password", config: {} };
    case "number":
      return { ...common, type: "number", config: {} };
    case "select-string":
      return { ...common, type: "select-string", config: { options: [] } };
    case "select-number":
      return { ...common, type: "select-number", config: { options: [] } };
    case "multi-select":
      return { ...common, type: "multi-select", config: { options: [] } };
    case "radio":
      return { ...common, type: "radio", config: { options: [] } };
    case "checkbox-group":
      return { ...common, type: "checkbox-group", config: { options: [] } };
    case "boolean":
      return { ...common, type: "boolean", config: {} };
    case "segmented":
      return { ...common, type: "segmented", config: { options: [] } };
    case "slider":
      return { ...common, type: "slider", config: { min: 0, max: 10 } };
    case "rating":
      return { ...common, type: "rating", config: {} };
    case "color":
      return { ...common, type: "color", config: {} };
    case "date":
      return { ...common, type: "date", config: {} };
    case "time":
      return { ...common, type: "time", config: {} };
    case "datetime":
      return { ...common, type: "datetime", config: {} };
    case "tags":
      return { ...common, type: "tags", config: {} };
    case "repeatable-group":
      return {
        ...common,
        type: "repeatable-group",
        config: { count: 1, itemLabel: "Item", questions: [] },
      };
  }
}

export function makeNestedQuestion(
  type: Exclude<QuestionType, "repeatable-group">,
  base?: Partial<QuestionBase>,
): NestedQuestion {
  return makeQuestion(type, base) as NestedQuestion;
}
