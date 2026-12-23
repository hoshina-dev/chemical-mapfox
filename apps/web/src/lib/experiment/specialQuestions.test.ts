import type { FormDoc } from "@repo/forms";
import { describe, expect, it } from "vitest";

import { experimentStandard, isStandardQuestion } from "./specialQuestions";

const form = (type: string): FormDoc =>
  ({
    name: "Client form",
    questions: [
      {
        id: "standard",
        type,
        label: "Norma badania",
        config: { options: [{ label: "PN-A", value: "PN-A" }, { label: "PN-B", value: "PN-B" }], default: "PN-A" },
      },
    ],
  }) as unknown as FormDoc;

describe("isStandardQuestion", () => {
  it("is only a text dropdown with the id standard", () => {
    expect(isStandardQuestion({ id: "standard", type: "select-string" })).toBe(true);
    expect(isStandardQuestion({ id: "standard", type: "string" })).toBe(false);
    expect(isStandardQuestion({ id: "norma", type: "select-string" })).toBe(false);
  });
});

describe("experimentStandard", () => {
  it("is the client's answer", () => {
    expect(experimentStandard({ clientForm: form("select-string"), values: { standard: "PN-B" } })).toBe("PN-B");
  });
  it("falls back to the dropdown's default", () => {
    expect(experimentStandard({ clientForm: form("select-string"), values: {} })).toBe("PN-A");
  });
  it("is blank when the method asks no standard", () => {
    expect(experimentStandard({ clientForm: { name: "", questions: [] }, values: { standard: "PN-B" } })).toBe("");
    expect(experimentStandard({ clientForm: form("string"), values: { standard: "PN-B" } })).toBe("");
  });
});
