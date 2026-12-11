"use client";

import { Alert, Button, Group, Paper, Stack, Text } from "@mantine/core";
import { useForm } from "@mantine/form";
import type { FormDoc, Question } from "@repo/forms";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { saveSampleClientFormAction } from "@/app/actions/sample-client-form";
import { LinkButton } from "@/components/links";
import { emptyDraft, type FormDraft, getQuestionTypeLabel, type TranslateFn } from "@/lib/builder";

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
  backHref,
}: {
  sampleId: string;
  fixed: Question[];
  initial: FormDoc;
  backHref: string;
}) {
  const t = useTranslations("staff.sampleClientForm");
  const tBuilder = useTranslations("builder");
  const router = useRouter();
  // The builder's section editor works on a whole draft; only its client form is used.
  const form = useForm<FormDraft>({ initialValues: { ...emptyDraft(), clientForm: initial } });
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

  return (
    <Stack gap="lg" maw={900}>
      <Paper withBorder radius="md" p="lg">
        <Stack gap="xs">
          <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
            {t("fixedTitle")}
          </Text>
          <Text size="sm" c="dimmed">
            {t("fixedHint")}
          </Text>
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
        </Stack>
      </Paper>

      <SectionEditor form={form} path="clientForm" defaultOpen />

      {error && (
        <Alert color="red" variant="light" style={{ whiteSpace: "pre-line" }}>
          {error}
        </Alert>
      )}
      <Group justify="flex-end">
        {saved && (
          <Text size="sm" c="green">
            {t("saved")}
          </Text>
        )}
        <LinkButton href={backHref} variant="default">
          {t("back")}
        </LinkButton>
        <Button color="green" loading={isPending} onClick={save}>
          {t("save")}
        </Button>
      </Group>
    </Stack>
  );
}
