import "server-only";

import type { ExperimentTemplate } from "@repo/forms";
import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/app/actions/onboarding";
import { compileDishCalculations } from "@/lib/builder";
import type { StoredTemplate } from "@/lib/experiment/templates";
import { onboardingPath, sampleOnboardingPath, templateBuilderPath } from "@/lib/internal/routes";
import { logHandledError } from "@/lib/log/handled";
import {
  createSampleType,
  createTemplate,
  ExperimentManagerError,
  getTemplate,
  getTemplateRevision,
  listSampleTypes,
  experimentManagerMessage,
  setSampleTypeWebVisibility,
  setTemplateWebVisibility,
  updateTemplate,
} from "@/lib/experiment-manager/client";
import { templateBody, templateToLoaded } from "@/lib/experiment-manager/mappers";

import { inspectFormulas } from "./formulas";

export interface OnboardInput {
  sampleId?: string;
  sampleName?: string;
  sampleDescription?: string;
  title: string;
  description?: string;
  /** Revise this template instead of creating one (it keeps its sample type). */
  templateId?: string;
  template: ExperimentTemplate;
  /** Also show the sample type and the method on the public catalogue. */
  publish?: boolean;
}

export interface OnboardedTemplate {
  sampleId: string;
  sampleName: string;
  createdSample: boolean;
  templateId: string;
  revision: string;
  saved: true;
  validation: "static";
  worksheetVerification: "not-run";
  published: boolean;
  warning?: string;
}

export function refreshOnboarding(sampleId?: string) {
  revalidatePath("/");
  revalidatePath("/experiment/request/listing");
  revalidatePath(onboardingPath());
  if (sampleId) revalidatePath(sampleOnboardingPath(sampleId));
}

function failure(
  error: unknown,
  fallback: string,
  op: string,
): ActionResult<never> {
  const status = error instanceof ExperimentManagerError ? error.status : undefined;
  logHandledError(error, { op, status, expected: status === 409 });
  return { success: false, error: experimentManagerMessage(error, fallback), status };
}

/** The sample type by id, else by name (case-insensitive), created when the name is new. */
async function resolveSample(
  actor: string,
  input: OnboardInput,
): Promise<ActionResult<{ id: string; name: string; created: boolean }>> {
  const samples = await listSampleTypes(actor);
  if (input.sampleId) {
    const sample = samples.find((s) => s.id === input.sampleId);
    if (!sample)
      return { success: false, error: `No sample with id ${input.sampleId}.` };
    return {
      success: true,
      data: { id: sample.id, name: sample.name, created: false },
    };
  }
  const name = input.sampleName?.trim();
  if (!name) return { success: false, error: "Give sampleId or sampleName." };
  const existing = samples.find(
    (s) => s.name.trim().toLowerCase() === name.toLowerCase(),
  );
  if (existing)
    return {
      success: true,
      data: { id: existing.id, name: existing.name, created: false },
    };
  const created = await createSampleType(actor, {
    name,
    description: input.sampleDescription?.trim() || null,
  });
  return {
    success: true,
    data: { id: created.id, name: created.name, created: true },
  };
}

/** Create or revise a method from forms and formulas the caller extracted. */
export async function onboardTemplate(
  actor: string,
  input: OnboardInput,
): Promise<ActionResult<OnboardedTemplate>> {
  const meta = {
    title: input.title.trim(),
    description: input.description?.trim(),
  };
  if (!meta.title)
    return { success: false, error: "Template title is required." };
  // Results belong to experiments, never to a template.
  const template: ExperimentTemplate = {
    ...input.template,
    calculations: Object.fromEntries(
      Object.entries(input.template.calculations).map(([name, { formula }]) => [
        name,
        { formula },
      ]),
    ),
  };
  const dish = compileDishCalculations(
    template.labForm,
    Object.keys(template.calculations),
  );
  if (dish.issues.length > 0) {
    return {
      success: false,
      error: [...dish.issues, "See read_doc with id staff/dish-runs."].join("\n"),
    };
  }
  template.calculations = { ...template.calculations, ...dish.generated };
  const issues = inspectFormulas(template);
  if (issues.length > 0) {
    return {
      success: false,
      error: issues.map((issue) => issue.message).join("\n"),
    };
  }

  let sample: { id: string; name: string; created: boolean };
  let saved: Awaited<ReturnType<typeof getTemplate>>;
  try {
    if (input.templateId) {
      saved = await updateTemplate(
        actor,
        input.templateId,
        templateBody(meta, template),
      );
      const name = (await listSampleTypes(actor)).find(
        (s) => s.id === saved.sampleTypeId,
      )?.name;
      sample = { id: saved.sampleTypeId, name: name ?? "", created: false };
    } else {
      const resolved = await resolveSample(actor, input);
      if (!resolved.success) return resolved;
      sample = resolved.data;
      saved = await createTemplate(actor, sample.id, templateBody(meta, template));
    }
  } catch (error) {
    return failure(
      error,
      "Could not save this template.",
      "onboardTemplate.save",
    );
  }

  let published = false;
  let warning: string | undefined;
  if (input.publish === true) {
    try {
      await setSampleTypeWebVisibility(actor, sample.id, true);
      saved = await setTemplateWebVisibility(actor, saved.id, true);
      published = true;
    } catch (error) {
      logHandledError(error, {
        op: "onboardTemplate.publish",
        sampleId: sample.id,
      });
      warning = experimentManagerMessage(
        error,
        "The template was saved, but it was not published.",
      );
    }
  }

  refreshOnboarding(sample.id);
  return {
    success: true,
    data: {
      sampleId: sample.id,
      sampleName: sample.name,
      createdSample: sample.created,
      templateId: saved.id,
      revision: getTemplateRevision(saved),
      saved: true,
      validation: "static",
      worksheetVerification: "not-run",
      published,
      warning,
    },
  };
}

export async function renameTemplateQuestion(
  actor: string,
  input: { templateId: string; questionId: string; revision: string; label: string },
): Promise<ActionResult<{ templateId: string; questionId: string; label: string; revision: string; visible: boolean }>> {
  const { templateId, questionId, revision, label } = input;
  try {
    const saved = await updateTemplate(actor, templateId, (current) => {
      if (getTemplateRevision(current) !== revision) {
        throw new ExperimentManagerError("Stale template revision", 409, "The method changed. Read it again with get_template and retry using the new revision.");
      }
      if (!templateToLoaded(current).valid) {
        throw new ExperimentManagerError("Invalid template", 422, "The stored template is invalid and needs repair in the builder before editing a question.");
      }

      // Edit the wire copy so legacy formula and field representations survive the PUT.
      const template = structuredClone(current.template) as Record<string, unknown> & StoredTemplate;
      const matches = [template.clientForm, template.labForm].flatMap((form) =>
        form?.questions.flatMap((question) =>
          question.type === "repeatable-group" ? [question, ...question.config.questions] : [question],
        ).filter((question) => question.id === questionId) ?? [],
      );
      const [question] = matches;
      if (!question || matches.length !== 1) {
        throw new ExperimentManagerError("Question ID is missing or ambiguous", 422, `Expected exactly one question with id ${questionId}.`);
      }
      if (question.label === label) return null;
      question.label = label;
      return { name: current.name, description: current.description, template };
    });
    refreshOnboarding(saved.sampleTypeId);
    revalidatePath(templateBuilderPath({ sampleId: saved.sampleTypeId, templateId: saved.id }));
    return {
      success: true,
      data: { templateId: saved.id, questionId, label, revision: getTemplateRevision(saved), visible: saved.isVisibleOnWeb },
    };
  } catch (error) {
    return failure(error, "Could not rename this question.", "renameTemplateQuestion");
  }
}

/** Show or hide a sample type, or one of its templates. */
export async function setCatalogueVisibility(
  actor: string,
  sampleId: string,
  templateId: string | undefined,
  visible: boolean,
): Promise<ActionResult<null>> {
  try {
    if (templateId) {
      const template = await getTemplate(actor, templateId);
      if (template.sampleTypeId !== sampleId) {
        return {
          success: false,
          error: `Template ${templateId} is not under sample ${sampleId}.`,
        };
      }
      await setTemplateWebVisibility(actor, templateId, visible);
    } else {
      await setSampleTypeWebVisibility(actor, sampleId, visible);
    }
    return { success: true, data: null };
  } catch (error) {
    return failure(
      error,
      "Could not change the catalogue.",
      "setCatalogueVisibility",
    );
  } finally {
    refreshOnboarding(sampleId);
  }
}
