import type { ExperimentTemplate } from "@repo/forms";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/log/handled", () => ({ logHandledError: vi.fn() }));
vi.mock("@/lib/experiment-manager/client", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/experiment-manager/client")>()),
  createSampleType: vi.fn(),
  createTemplate: vi.fn(),
  getTemplate: vi.fn(),
  listSampleTypes: vi.fn(),
  setSampleTypeWebVisibility: vi.fn(),
  setTemplateWebVisibility: vi.fn(),
  updateTemplate: vi.fn(),
}));

import {
  createSampleType,
  createTemplate,
  type ExperimentTemplate as StoredTemplate,
  getTemplate,
  getTemplateRevision,
  listSampleTypes,
  type SampleType,
  ExperimentManagerError,
  setSampleTypeWebVisibility,
  setTemplateWebVisibility,
  updateTemplate,
} from "@/lib/experiment-manager/client";

import { onboardTemplate, renameTemplateQuestion, setCatalogueVisibility } from "./onboarding";

const template: ExperimentTemplate = {
  clientForm: { name: "Client", questions: [] },
  labForm: {
    name: "Lab",
    questions: [{ id: "mass", type: "number", label: "Mass" }],
  },
  calculations: { double: { formula: "values['mass'] * 2", result: 4 } },
};

const water = { id: "s-water", name: "Water" } as SampleType;
const saved = (id: string, sampleTypeId: string) =>
  ({ id, sampleTypeId }) as StoredTemplate;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(listSampleTypes).mockResolvedValue([water]);
  vi.mocked(createTemplate).mockResolvedValue(saved("t-new", "s-water"));
});

describe("onboardTemplate", () => {
  it("reuses a sample matched by name (any case) and saves formulas without results", async () => {
    const result = await onboardTemplate("staff-ada", {
      sampleName: " water ",
      title: " pH ",
      template,
    });

    expect(result).toMatchObject({
      success: true,
      data: {
        sampleId: "s-water",
        createdSample: false,
        templateId: "t-new",
        published: false,
        saved: true,
        validation: "static",
        worksheetVerification: "not-run",
      },
    });
    expect(createSampleType).not.toHaveBeenCalled();
    expect(createTemplate).toHaveBeenCalledWith("staff-ada", "s-water", {
      name: "pH",
      description: null,
      template: expect.objectContaining({
        calculations: { double: { formula: "values['mass'] * 2" } },
      }),
    });
  });

  it("creates the sample when the name is new", async () => {
    vi.mocked(createSampleType).mockResolvedValue({
      id: "s-coal",
      name: "Coal",
    } as SampleType);
    vi.mocked(createTemplate).mockResolvedValue(saved("t-new", "s-coal"));

    const result = await onboardTemplate("staff-ada", {
      sampleName: "Coal",
      title: "Ash",
      template,
    });
    expect(result).toMatchObject({
      success: true,
      data: { sampleId: "s-coal", createdSample: true },
    });
    expect(createSampleType).toHaveBeenCalledWith("staff-ada", {
      name: "Coal",
      description: null,
    });
  });

  it("saves nothing when a formula reads an unknown question", async () => {
    const result = await onboardTemplate("staff-ada", {
      sampleName: "Water",
      title: "pH",
      template: {
        ...template,
        calculations: { bad: { formula: "values['volume'] * 2" } },
      },
    });

    expect(result).toMatchObject({
      success: false,
      error: expect.stringContaining("volume"),
    });
    expect(listSampleTypes).not.toHaveBeenCalled();
    expect(createTemplate).not.toHaveBeenCalled();
  });

  it("revises a template in place under its own sample", async () => {
    vi.mocked(updateTemplate).mockResolvedValue(saved("t-1", "s-water"));

    const result = await onboardTemplate("staff-ada", {
      templateId: "t-1",
      title: "pH v2",
      template,
    });
    expect(result).toMatchObject({
      success: true,
      data: { sampleId: "s-water", sampleName: "Water", templateId: "t-1" },
    });
    expect(updateTemplate).toHaveBeenCalledWith(
      "staff-ada",
      "t-1",
      expect.objectContaining({ name: "pH v2" }),
    );
    expect(createTemplate).not.toHaveBeenCalled();
  });

  it("shows the sample and the method only when asked, and keeps the save when that fails", async () => {
    vi.mocked(setTemplateWebVisibility).mockRejectedValue(
      new ExperimentManagerError("x", 409, "busy"),
    );

    const result = await onboardTemplate("staff-ada", {
      sampleId: "s-water",
      title: "pH",
      template,
      publish: true,
    });
    expect(setSampleTypeWebVisibility).toHaveBeenCalledWith(
      "staff-ada",
      "s-water",
      true,
    );
    expect(result).toMatchObject({
      success: true,
      data: {
        templateId: "t-new",
        published: false,
        warning: expect.stringContaining("busy"),
      },
    });
  });

  it("refuses an unknown sample id or no sample at all", async () => {
    expect(
      await onboardTemplate("staff-ada", {
        sampleId: "s-x",
        title: "pH",
        template,
      }),
    ).toMatchObject({
      success: false,
      error: "No sample with id s-x.",
    });
    expect(
      await onboardTemplate("staff-ada", { title: "pH", template }),
    ).toMatchObject({
      success: false,
      error: "Give sampleId or sampleName.",
    });
    expect(createTemplate).not.toHaveBeenCalled();
  });
});

describe("renameTemplateQuestion", () => {
  const original: StoredTemplate = {
    id: "t-1",
    sampleTypeId: "s-water",
    name: "Quality check",
    description: "Existing description",
    isVisibleOnWeb: true,
    displayOrder: 2,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-02T00:00:00Z",
    template: {
      clientForm: { name: "Client", questions: [{ id: "sample", type: "string", label: "Sample" }] },
      labForm: {
        name: "Lab",
        questions: [
          { id: "instrument", type: "string", label: "Equipment", required: true },
          { id: "mass", type: "number", label: "Mass" },
        ],
      },
      calculations: { double: "values['mass'] * 2" },
    },
  };

  beforeEach(() => {
    vi.mocked(updateTemplate).mockImplementation(async (_actor, _id, update) => {
      if (typeof update !== "function") throw new Error("Expected a field edit");
      const body = update(original);
      return body ? { ...original, ...body, description: body.description ?? null } : original;
    });
  });

  it("changes only the equipment label and keeps the existing method visible", async () => {
    const revision = getTemplateRevision(original);
    const result = await renameTemplateQuestion("staff-ada", {
      templateId: original.id,
      questionId: "instrument",
      revision,
      label: "Instrument ID (QA)",
    });
    expect(result).toMatchObject({ success: true, data: { templateId: original.id, questionId: "instrument", visible: true } });
    const updated = await vi.mocked(updateTemplate).mock.results[0]!.value as StoredTemplate;
    const expected = structuredClone(original);
    const labForm = expected.template.labForm as ExperimentTemplate["labForm"];
    labForm.questions[0]!.label = "Instrument ID (QA)";
    expect(updated).toEqual(expected);
    expect(getTemplateRevision(updated)).not.toEqual(revision);
    expect(createTemplate).not.toHaveBeenCalled();
    expect(setTemplateWebVisibility).not.toHaveBeenCalled();
  });

  it("refuses to overwrite a newer revision", async () => {
    const revision = getTemplateRevision({ ...original, updatedAt: original.createdAt });
    const result = await renameTemplateQuestion("staff-ada", {
      templateId: original.id,
      questionId: "instrument",
      revision,
      label: "Instrument ID (QA)",
    });
    expect(result).toMatchObject({ success: false, status: 409, error: expect.stringContaining("get_template") });
  });

  it("reports a missing question without rewriting the method", async () => {
    const result = await renameTemplateQuestion("staff-ada", {
      templateId: original.id,
      questionId: "no_such_field",
      revision: getTemplateRevision(original),
      label: "Instrument ID (QA)",
    });
    expect(result).toMatchObject({ success: false, status: 422 });
    expect(original.template).toMatchObject({ labForm: { questions: [{ id: "instrument", label: "Equipment" }, { id: "mass" }] } });
  });

  it("preserves the revision if the requested label is already set", async () => {
    const revision = getTemplateRevision(original);
    const result = await renameTemplateQuestion("staff-ada", {
      templateId: original.id,
      questionId: "instrument",
      revision,
      label: "Equipment",
    });
    expect(result).toMatchObject({ success: true, data: { revision } });
  });

  it("renames a repeatable-group child in place", async () => {
    const inGroup = structuredClone(original);
    const form = inGroup.template.labForm as ExperimentTemplate["labForm"];
    form.questions = [{
      id: "dishes",
      type: "repeatable-group",
      label: "Dishes",
      config: {
        count: 2,
        questions: [{ id: "instrument", type: "string", label: "Equipment", required: true }],
      },
    }];
    vi.mocked(updateTemplate).mockImplementationOnce(async (_actor, _id, update) => {
      if (typeof update !== "function") throw new Error("Expected a field edit");
      const body = update(inGroup);
      return { ...inGroup, template: body?.template ?? inGroup.template };
    });

    const result = await renameTemplateQuestion("staff-ada", {
      templateId: original.id,
      questionId: "instrument",
      revision: getTemplateRevision(inGroup),
      label: "Instrument ID (QA)",
    });
    expect(result).toMatchObject({ success: true });
    const updated = await vi.mocked(updateTemplate).mock.results[0]!.value as StoredTemplate;
    expect(updated.template).toMatchObject({ labForm: { questions: [{
      id: "dishes",
      config: { count: 2, questions: [{ id: "instrument", type: "string", label: "Instrument ID (QA)", required: true }] },
    }] } });
  });
});

describe("setCatalogueVisibility", () => {
  it("refuses a template that belongs to another sample", async () => {
    vi.mocked(getTemplate).mockResolvedValue(saved("t-1", "s-other"));

    const result = await setCatalogueVisibility(
      "staff-ada",
      "s-water",
      "t-1",
      true,
    );
    expect(result.success).toBe(false);
    expect(setTemplateWebVisibility).not.toHaveBeenCalled();
  });

  it("toggles the whole sample without a template id", async () => {
    const result = await setCatalogueVisibility(
      "staff-ada",
      "s-water",
      undefined,
      false,
    );
    expect(result.success).toBe(true);
    expect(setSampleTypeWebVisibility).toHaveBeenCalledWith(
      "staff-ada",
      "s-water",
      false,
    );
  });
});
