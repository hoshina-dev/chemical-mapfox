"use client";

import { ExperimentTemplate } from "@repo/forms";
import {
  Alert,
  Button,
  Code,
  Drawer,
  Group,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import {
  createTemplateAction,
  deleteTemplateAction,
  updateTemplateAction,
} from "@/app/actions/onboarding";
import { compileDishCalculations, type FormDraft, fromDraft } from "@/lib/builder";
import {
  onboardingPath,
  templateBuilderPath,
  reportFormPath,
} from "@/lib/internal/routes";
import type { ReportForm } from "@/lib/experiment-manager/client";
import { resultsRemoved, rowsRemoved } from "@/lib/report/reportTable";
import { restoreResults } from "@/lib/report/restoreResults";

import { CalculationsEditor } from "./CalculationsEditor";
import { CollapsiblePanel } from "./CollapsiblePanel";
import { DishRunEditor } from "./DishRunEditor";
import { textProps } from "./fieldProps";
import { SectionEditor } from "./SectionEditor";
import { TemplatePreview } from "./TemplatePreview";

const FLASH_MS = 2500;

interface BuilderAppProps {
  initial: FormDraft;
  mode: "create" | "edit";
  sampleId: string;
  sampleName?: string;
  templateId?: string;
  /** Stable lineage id — required for PUT updates in edit mode. */
  lineageId?: string;
  /** The sample type's results table (edit mode): which of this method's results it prints. */
  reportForm?: ReportForm;
}

export function BuilderApp({
  initial,
  mode,
  sampleId,
  sampleName,
  templateId,
  lineageId,
  reportForm = { sections: [] },
}: BuilderAppProps) {
  const t = useTranslations("builder");
  const router = useRouter();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Rows the last save took off the report table (experiment-manager drops them).
  const [removedFromReport, setRemovedFromReport] = useState<string[]>([]);
  const [debugPayload, setDebugPayload] = useState<unknown>(null);
  const [isPending, startTransition] = useTransition();
  // Like the report table: a refused change is undone, said in red, and the panels it
  // touched flash red and fade.
  const [undone, setUndone] = useState(false);
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(false), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flash]);

  const form = useForm<FormDraft>({
    initialValues: initial,
  });

  const draftTemplate = previewOpen ? safeTemplate(form.values) : null;

  const save = () => {
    // A dish run that cannot compile would save without its accepted pair and
    // reported values, which lets staff finish with disagreeing dishes.
    const dishIssues = compileDishCalculations(form.values.labForm).issues;
    if (dishIssues.length > 0) {
      setSaveError(dishIssues.join("\n"));
      setUndone(false);
      return;
    }
    const { meta, template } = fromDraft(form.values);
    const parsed = ExperimentTemplate.safeParse(template);
    if (!parsed.success) {
      setSaveError(t("fixValidation"));
      setDebugPayload({ meta, template, validationErrors: parsed.error.format() });
      return;
    }
    setSaveError(null);
    setUndone(false);
    setDebugPayload(null);
    setRemovedFromReport([]);
    const payload = { meta, template: parsed.data };
    const removed = templateId
      ? rowsRemoved(templateId, reportForm, parsed.data)
      : [];
    startTransition(async () => {
      if (mode === "create") {
        const result = await createTemplateAction(sampleId, payload);
        if (!result.success) {
          setSaveError(result.error);
          setDebugPayload({ sampleId, ...payload });
          return;
        }
        router.push(templateBuilderPath({ sampleId, templateId: result.data.id }));
        router.refresh();
        return;
      }
      if (!templateId || !lineageId) return;
      const result = await updateTemplateAction({ sampleId, templateId }, payload);
      if (!result.success) {
        // Refused because the save takes printed results off the report (a method
        // shown on the web, or one with finished experiments): put back only those,
        // keep every other edit. (A 409 with a renamed method may be its name.)
        const printed = resultsRemoved(templateId, reportForm, parsed.data);
        if (result.status === 409 && printed.length > 0 && form.values.title.trim() === initial.title.trim()) {
          const back = restoreResults(form.values, initial, printed);
          if (back.restored.length > 0) {
            form.setValues(back.draft);
            setSaveError(`${result.error}\n${t("broughtBack", { fields: back.restored.join(", ") })}`);
            setUndone(true);
            setFlash(true);
            return;
          }
        }
        setSaveError(result.error);
        setDebugPayload({ sampleId, templateId, lineageId, ...payload });
        return;
      }
      setRemovedFromReport(removed);
      if (result.data.id !== templateId) {
        router.push(
          templateBuilderPath({ sampleId, templateId: result.data.id }),
        );
      }
      router.refresh();
    });
  };

  const remove = () => {
    if (!templateId) return;
    const removed = rowsRemoved(templateId, reportForm, null);
    const confirmText =
      removed.length > 0 ? t("deleteConfirmReport", { count: removed.length }) : t("deleteConfirm");
    if (!window.confirm(confirmText)) return;
    startTransition(async () => {
      const result = await deleteTemplateAction({ sampleId, templateId });
      if (!result.success) {
        setSaveError(result.error);
        setDebugPayload({ sampleId, templateId });
        return;
      }
      router.push(onboardingPath());
      router.refresh();
    });
  };

  return (
    <Stack gap="md">
      <Group justify="space-between">
        <Title order={2}>
          {mode === "create"
            ? t("newTemplateTitle")
            : t("editTitle", { title: form.values.title || initial.title })}
        </Title>
        <Button variant="subtle" component={Link} href={onboardingPath()}>
          {t("backToTemplates")}
        </Button>
      </Group>

      {saveError && debugPayload != null && (
        <Stack gap="xs">
          <Text size="xs" c="dimmed" fw={600}>
            {t("payloadForDebugging")}
          </Text>
          <Code
            block
            style={{ maxHeight: 320, overflow: "auto", whiteSpace: "pre" }}
          >
            {JSON.stringify(debugPayload, null, 2)}
          </Code>
        </Stack>
      )}

      <CollapsiblePanel title={t("metadata.title")} subtitle={t("metadata.subtitle")}>
        {sampleName && (
          <Text size="sm">
            {t("metadata.associatedWithSample", { name: sampleName })}
          </Text>
        )}
        {mode === "edit" && templateId && (
          <TextInput label={t("metadata.templateId")} value={templateId} disabled />
        )}
        <TextInput label={t("metadata.name")} required {...textProps(form, "title")} />
        <TextInput
          label={t("metadata.description")}
          {...textProps(form, "description")}
        />
      </CollapsiblePanel>

      <SectionEditor form={form} path="clientForm" defaultOpen={false} namePlaceholder={form.values.title} methodClientForm />
      <SectionEditor form={form} path="labForm" defaultOpen={false} />
      <Stack
        gap="md"
        style={{
          border: `1px solid ${flash ? "var(--mantine-color-red-filled)" : "transparent"}`,
          transition: "border-color 1s ease-out",
          borderRadius: "var(--mantine-radius-md)",
        }}
      >
        <CollapsiblePanel title={t("dishRun.title")} subtitle={t("dishRun.subtitle")}>
          <DishRunEditor form={form} />
        </CollapsiblePanel>
        <CalculationsEditor form={form} defaultOpen={false} />
      </Stack>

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
        {/* Next to the buttons that caused it, so it is seen without scrolling. */}
        {removedFromReport.length > 0 && (
          <Alert
            color="yellow"
            variant="light"
            title={t("removedFromReportTitle")}
            withCloseButton
            onClose={() => setRemovedFromReport([])}
          >
            <Text size="sm">
              {t("removedFromReportBody", { fields: removedFromReport.join(", ") })}
            </Text>
          </Alert>
        )}
        {saveError && (
          <Alert
            color="red"
            variant="light"
            title={undone ? t("changeUndoneTitle") : t("saveFailedTitle")}
            withCloseButton
            onClose={() => setSaveError(null)}
          >
            <Text size="sm" style={{ whiteSpace: "pre-line" }}>
              {saveError}
            </Text>
          </Alert>
        )}
        <Group>
          <Button variant="default" onClick={() => setPreviewOpen(true)}>
            {t("livePreview")}
          </Button>
          <Button onClick={save} loading={isPending} color="green">
            {mode === "create" ? t("createTemplate") : t("saveChanges")}
          </Button>
          {mode === "edit" && templateId && (
            <Button
              variant="light"
              component={Link}
              href={reportFormPath(sampleId)}
            >
              {t("designPdf")}
            </Button>
          )}
          {mode === "edit" && templateId && (
            <Button
              color="red"
              variant="light"
              onClick={remove}
              loading={isPending}
            >
              {t("delete")}
            </Button>
          )}
        </Group>
      </Stack>

      <Drawer
        opened={previewOpen}
        onClose={() => setPreviewOpen(false)}
        position="right"
        size="xl"
        title={t("livePreview")}
      >
        {draftTemplate ? (
          <TemplatePreview template={draftTemplate} />
        ) : (
          <Alert color="red" variant="light" title={t("draftNotValidTitle")}>
            {t("draftNotValidBody")}
          </Alert>
        )}
      </Drawer>
    </Stack>
  );
}

function safeTemplate(draft: FormDraft): ExperimentTemplate | null {
  const { template } = fromDraft(draft);
  const parsed = ExperimentTemplate.safeParse(template);
  if (!parsed.success) return null;
  return parsed.data;
}
