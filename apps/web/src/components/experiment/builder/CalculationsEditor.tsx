"use client";

import { useState } from "react";
import {
  ActionIcon,
  Button,
  Code,
  Divider,
  Drawer,
  Group,
  Input,
  List,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import type { UseFormReturnType } from "@mantine/form";
import { useTranslations } from "next-intl";

import type { FormDraft } from "@/lib/builder";

import { CollapsiblePanel } from "./CollapsiblePanel";
import { FormulaEditor } from "./FormulaEditor";
import { isAccreditedCalculation } from "@/lib/experiment/specialQuestions";
import { SPECIAL_COLOR, specialField } from "./special";

interface CalculationsEditorProps {
  form: UseFormReturnType<FormDraft>;
  /** Collapsed by default: dish formulas are authored in the dish-run panel. */
  defaultOpen?: boolean;
}

interface CalcRowProps {
  isFirst: boolean;
  formula: string;
  onFormulaChange: (value: string) => void;
  onExpand: () => void;
  nameProps: ReturnType<UseFormReturnType<FormDraft>["getInputProps"]>;
  onDelete: () => void;
}

export function CalcRow({
  isFirst,
  formula,
  onFormulaChange,
  onExpand,
  nameProps,
  onDelete,
}: CalcRowProps) {
  const t = useTranslations("builder.calculations");
  const [confirmDelete, setConfirmDelete] = useState(false);
  // the special `accredited` calculation: the report reads it (NA when false)
  const special = isAccreditedCalculation(
    nameProps.value as string | undefined,
  );

  return (
    <Stack gap={4}>
      <Group gap="xs" wrap="nowrap" align="flex-start">
        <TextInput
          label={isFirst ? t("name") : undefined}
          placeholder={t("namePlaceholder")}
          style={{ flex: 1 }}
          {...nameProps}
          styles={special ? specialField : undefined}
        />
        <Input.Wrapper
          label={isFirst ? t("formula") : undefined}
          style={{ flex: 2 }}
        >
          <FormulaEditor
            value={formula}
            onChange={onFormulaChange}
            label={t("formula")}
            onExpand={onExpand}
            placeholder={t("formulaPlaceholder")}
          />
        </Input.Wrapper>
        <Group gap={4} wrap="nowrap" mt={isFirst ? 25 : 0}>
          <Tooltip label={t("openCodeEditor")}>
            <ActionIcon
              variant="subtle"
              onClick={onExpand}
              aria-label={t("openCodeEditor")}
            >
              ⤢
            </ActionIcon>
          </Tooltip>
          {confirmDelete ? (
            <Group gap={4} wrap="nowrap">
              <Text size="xs" c="red" fw={600}>
                {t("deleteConfirm")}
              </Text>
              <Button size="compact-xs" color="red" onClick={onDelete}>
                {t("yes")}
              </Button>
              <Button
                size="compact-xs"
                variant="default"
                onClick={() => setConfirmDelete(false)}
              >
                {t("no")}
              </Button>
            </Group>
          ) : (
            <ActionIcon
              color="red"
              variant="subtle"
              onClick={() => setConfirmDelete(true)}
              aria-label={t("remove")}
            >
              ✕
            </ActionIcon>
          )}
        </Group>
      </Group>
      {special && (
        <Text size="sm" c={SPECIAL_COLOR} fw={500}>
          {t("specialAccredited")}
        </Text>
      )}
    </Stack>
  );
}

export function CalculationsEditor({
  form,
  defaultOpen,
}: CalculationsEditorProps) {
  const t = useTranslations("builder.calculations");
  const calcs = form.values.calculations;
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const activeCalc = activeIndex === null ? null : calcs[activeIndex];

  return (
    <CollapsiblePanel
      title={t("title")}
      subtitle={t("subtitle")}
      badge={t("formulaCount", { count: calcs.length })}
      defaultOpen={defaultOpen}
    >
      <Stack gap="sm" style={{ width: "100%" }}>
        {calcs.length === 0 && (
          <Text size="sm" c="dimmed">
            {t("none")}
          </Text>
        )}
        {calcs.map((calc, i) => (
          <CalcRow
            key={i}
            isFirst={i === 0}
            formula={calc.formula}
            onFormulaChange={(value) =>
              form.setFieldValue(`calculations.${i}.formula`, value)
            }
            onExpand={() => setActiveIndex(i)}
            nameProps={form.getInputProps(`calculations.${i}.name`)}
            onDelete={() => form.removeListItem("calculations", i)}
          />
        ))}
        <Group>
          <Button
            size="xs"
            variant="light"
            onClick={() =>
              form.insertListItem("calculations", { name: "", formula: "" })
            }
          >
            {t("add")}
          </Button>
        </Group>
      </Stack>

      <Drawer
        opened={activeIndex !== null}
        onClose={() => setActiveIndex(null)}
        position="right"
        size="lg"
        title={
          <Text fw={600}>
            {activeCalc?.name
              ? t("editFormulaNamed", { name: activeCalc.name })
              : t("editFormula")}
          </Text>
        }
      >
        {activeIndex !== null && activeCalc && (
          <Stack gap="sm">
            <FormulaEditor
              value={activeCalc.formula}
              label={t("formula")}
              onChange={(value) =>
                form.setFieldValue(`calculations.${activeIndex}.formula`, value)
              }
            />

            <Divider />

            <div>
              <Text size="sm" fw={600}>
                {t("availableInFormulas")}
              </Text>
              <List size="xs" spacing={2} mt={4}>
                <List.Item>
                  <Code>values[&apos;question_id&apos;]</Code> —{" "}
                  {t("helpValues")}
                </List.Item>
                <List.Item>{t("helpOtherCalcs")}</List.Item>
                <List.Item>{t("helpMath")}</List.Item>
                <List.Item>{t("helpBuiltins")}</List.Item>
              </List>
              <Text size="xs" c="dimmed" mt={6}>
                {t("helpMultiline")}
              </Text>
            </div>

            <Group justify="flex-end">
              <Button onClick={() => setActiveIndex(null)}>{t("done")}</Button>
            </Group>
          </Stack>
        )}
      </Drawer>
    </CollapsiblePanel>
  );
}
