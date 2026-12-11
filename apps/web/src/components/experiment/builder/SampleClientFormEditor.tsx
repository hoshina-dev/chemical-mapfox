"use client";

import { Alert, Button, Group, Stack, Text } from "@mantine/core";
import { useForm } from "@mantine/form";
import type { FormDoc, Question } from "@repo/forms";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { saveSampleClientFormAction } from "@/app/actions/sample-client-form";
import { emptyDraft, type FormDraft, getQuestionTypeLabel, type TranslateFn } from "@/lib/builder";

import { CollapsiblePanel } from "./CollapsiblePanel";
import { SectionEditor } from "./SectionEditor";

/**
 * The sample's client form, asked once per request before each method's own questions:
 * the fixed questions (the report prints them; shown, not editable), then the sample's
 * own, edited like a method's client form.
 */
export function SampleClientFormEditor({
  sampleId,
  fixed,
  initial,
}: {
  sampleId: string;
  fixed: Question[];
  initial: FormDoc;
}) {
  const t = useTranslations("staff.sampleClientForm");
  const tBuilder = useTranslations("builder");
  const router = useRouter();
  // The builder's section editor works on a whole draft; only its client form is used.
  const form = useForm<FormDraft>({
    initialValues: { ...emptyDraft(), clientForm: initial },
  });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useTransition();

  const save = () => {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const result = await saveSampleClientFormAction(sampleId, form.values.clientForm);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setSaved(true);
      form.resetDirty();
      router.refresh();
    });
  };

  // The method builder's layout: full width, panels, the sticky save bar.
  return (
    <Stack gap="md">
      <CollapsiblePanel title={t("fixedTitle")} subtitle={t("fixedHint")}>
        {fixed.map((q) => (
          <Group key={q.id} justify="space-between" wrap="nowrap">
            <Text size="sm" fw={500}>
              {q.label}
            </Text>
            <Text size="xs" c="dimmed">
              {getQuestionTypeLabel(tBuilder as TranslateFn, q.type)} · {q.id}
            </Text>
          </Group>
        ))}
      </CollapsiblePanel>

      <SectionEditor form={form} path="clientForm" defaultOpen />

      <Stack
        gap="xs"
        style={{
          position: "sticky",
          bottom: 0,
          background: "var(--mantine-color-body)",
          padding: "var(--mantine-spacing-sm) 0",
          borderTop: "1px solid var(--mantine-color-default-border)",
          zIndex: 1,
        }}
      >
        {error && (
          <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)}>
            <Text size="sm" style={{ whiteSpace: "pre-line" }}>
              {error}
            </Text>
          </Alert>
        )}
        <Group>
          <Button color="green" loading={isPending} onClick={save}>
            {t("save")}
          </Button>
          {saved && (
            <Text size="sm" c="green">
              {t("saved")}
            </Text>
          )}
        </Group>
      </Stack>
    </Stack>
  );
}
