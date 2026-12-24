"use client";

import { useForm } from "@mantine/form";

import { CalcRow } from "@/components/experiment/builder/CalculationsEditor";
import { emptyDraft, type FormDraft } from "@/lib/builder";
import { ACCREDITED_CALCULATION } from "@/lib/experiment/specialQuestions";

/** The builder's own calculation row: a method's `accredited` calculation (name, formula). */
export function AccreditedCalculationExample({ formula }: { formula: string }) {
  const form = useForm<FormDraft>({
    initialValues: { ...emptyDraft(), calculations: [{ name: ACCREDITED_CALCULATION, formula }] },
  });
  const noop = () => {};
  return (
    <CalcRow
      isFirst
      formula={formula}
      onFormulaChange={noop}
      onExpand={noop}
      nameProps={form.getInputProps("calculations.0.name")}
      onDelete={noop}
    />
  );
}
