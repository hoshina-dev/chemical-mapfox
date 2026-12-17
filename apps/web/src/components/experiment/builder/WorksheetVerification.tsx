"use client";

import type { ExperimentTemplate } from "@repo/forms";
import { Alert, Badge, Button, Code, Group, Stack, Table, Text } from "@mantine/core";
import { useFormatter, useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { recordWorksheetVerificationAction } from "@/app/actions/worksheetVerification";
import { useEngineErrorMessage } from "@/lib/calculations/calculateExperiment";
import { CalculationEngineError, evaluateCalculations, firstFailure } from "@/lib/calculations/runner";
import type { CalculationDryRunResponse } from "@/lib/calculations/types";
import { ACCEPTED_PAIR_CALC } from "@/lib/forms/dishFormula";
import { resolveDishRun } from "@/lib/forms/dishRunResolve";
import {
  compareWorksheetCase,
  type WorksheetActual,
  type WorksheetCase,
  type WorksheetComparison,
} from "@/lib/forms/worksheetVerification";

async function runCase(template: ExperimentTemplate, example: WorksheetCase): Promise<WorksheetActual> {
  let report: CalculationDryRunResponse | undefined;
  const result = await resolveDishRun(template, example.values, async (request) => {
    const evaluation = await evaluateCalculations(request);
    report = evaluation.report;
    return report;
  });
  const readings = Object.fromEntries(Object.keys(example.expected.readings).map((target) => [
    target,
    Array.from({ length: result.activeDishCount }, () => null as number | null),
  ]));
  for (const pair of result.pairs) {
    for (const rule of pair.rules) {
      const column = readings[rule.target];
      if (!column) continue;
      column[pair.a - 1] ??= rule.valueA;
      column[pair.b - 1] ??= rule.valueB;
    }
  }
  const accepted = report?.calculations[ACCEPTED_PAIR_CALC];
  const pair = accepted?.result;
  const enginePair = Array.isArray(pair) && pair.length === 2 &&
    pair.every((index) => Number.isInteger(index) && index >= 0 && index < result.activeDishCount)
      ? [pair[0] + 1, pair[1] + 1] as [number, number]
      : null;
  const finalEntries = result.reported.filter(({ calculation }) => report?.calculations[calculation]?.status === "ok");
  const failure = report ? firstFailure(report) : null;
  const errors = [
    ...(failure ? [failure] : []),
    ...result.issues.map(({ code, detail, target }) => detail ?? [target, code].filter(Boolean).join(" · ")),
    ...(accepted?.status === "ok" && (pair === null || enginePair) ? [] : [ACCEPTED_PAIR_CALC]),
  ].slice(0, 20).map((error) => error.slice(0, 500));
  const repeat = result.phase === "AWAITING_NEXT_DISH" || result.phase === "NEEDS_REVIEW";
  return {
    readings,
    decision: result.phase === "DONE" ? "accept" : repeat ? "repeat" : null,
    finals: Object.fromEntries(finalEntries.map(({ calculation, value }) => [calculation, value])),
    labPair: result.acceptedPair,
    enginePair,
    errors,
  };
}

interface WorksheetVerificationProps {
  verificationId: string;
  template: ExperimentTemplate;
  cases: WorksheetCase[];
  initialComparisons: WorksheetComparison[];
}

export function WorksheetVerification({ verificationId, template, cases, initialComparisons }: WorksheetVerificationProps) {
  const t = useTranslations("builder.worksheetVerification");
  const format = useFormatter();
  const engineErrorMessage = useEngineErrorMessage();
  const [comparisons, setComparisons] = useState(initialComparisons);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const run = () => startTransition(async () => {
    setSaveError(null);
    setComparisons([]);
    const results: WorksheetActual[] = [];
    for (const example of cases) {
      try {
        results.push(await runCase(template, example));
      } catch (error) {
        const message = error instanceof CalculationEngineError ? engineErrorMessage(error) : t("runFailed");
        results.push({ readings: {}, decision: null, finals: {}, labPair: null, enginePair: null, errors: [message.slice(0, 500)] });
      }
    }
    setComparisons(cases.map((example, index) => compareWorksheetCase(example, results[index]!)));
    try {
      const saved = await recordWorksheetVerificationAction(verificationId, results);
      if (!saved.success) setSaveError(saved.error);
    } catch {
      setSaveError(t("saveFailed"));
    }
  });

  const numeric = (value: number | null | undefined) => value == null
    ? t(value === null ? "blank" : "unavailable")
    : format.number(value, { maximumFractionDigits: 20 });
  const series = (values: (number | null)[] | undefined) => values?.length
    ? format.list(values.map(numeric), { type: "unit" })
    : t("unavailable");
  const passed = comparisons.filter(({ matches }) => matches).length;

  return (
    <Stack gap="md">
      <Group justify="space-between">
        <Text size="sm">{t("examples", { count: cases.length })}</Text>
        <Button onClick={run} loading={isPending}>{t(comparisons.length ? "runAgain" : "run")}</Button>
      </Group>
      {comparisons.length > 0 && (
        <Alert color={passed === cases.length ? "green" : "red"} role="status">
          {t("summary", { passed, total: cases.length })}
        </Alert>
      )}
      {saveError && <Alert color="red" role="alert">{saveError}</Alert>}
      <Table.ScrollContainer minWidth={550}>
        <Table withTableBorder verticalSpacing="sm">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t("example")}</Table.Th>
              <Table.Th>{t("expected")}</Table.Th>
              <Table.Th>{t("actual")}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {cases.map(({ name, expected }, index) => {
              const comparison = comparisons[index];
              const actual = comparison?.actual;
              return (
                <Table.Tr key={name} style={{ verticalAlign: "top" }}>
                  <Table.Td>
                    <Stack gap={4} align="flex-start">
                      <Text fw={600} size="sm">{name}</Text>
                      {comparison && (
                        <Badge variant="light" color={comparison.matches ? "green" : "red"}>
                          {t(comparison.matches ? "matches" : "mismatch")}
                        </Badge>
                      )}
                    </Stack>
                  </Table.Td>
                  <Table.Td>
                    <Stack gap={4}>
                      {Object.entries(expected.readings).map(([key, values]) => (
                        <Text key={key} size="sm"><Code>{key}</Code> {series(values)}</Text>
                      ))}
                      <Text size="sm" fw={600}>{t(expected.decision)}</Text>
                      {Object.entries(expected.finals).map(([key, value]) => (
                        <Text key={key} size="sm"><Code>{key}</Code> {numeric(value)}</Text>
                      ))}
                    </Stack>
                  </Table.Td>
                  <Table.Td>
                    {actual ? (
                      <Stack gap={4}>
                        {Object.keys(expected.readings).map((key) => (
                          <Text key={key} size="sm"><Code>{key}</Code> {series(actual.readings[key])}</Text>
                        ))}
                        <Text size="sm" fw={600}>{t(actual.decision ?? "unavailable")}</Text>
                        {Object.keys(expected.finals).map((key) => (
                          <Text key={key} size="sm"><Code>{key}</Code> {numeric(actual.finals[key])}</Text>
                        ))}
                        {String(actual.labPair) !== String(actual.enginePair) && (
                          <Text size="sm" c="red">
                            {t("pairMismatch", { lab: series(actual.labPair ?? undefined), engine: series(actual.enginePair ?? undefined) })}
                          </Text>
                        )}
                        {actual.errors.length > 0 && <Text size="sm" c="red">{actual.errors.join(" · ")}</Text>}
                      </Stack>
                    ) : t("pending")}
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
    </Stack>
  );
}
