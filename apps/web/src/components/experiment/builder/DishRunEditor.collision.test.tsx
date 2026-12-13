import { useForm } from "@mantine/form";
import { describe, expect, it } from "vitest";

import { emptyDraft, type FormDraft } from "@/lib/builder";

import { render, screen } from "../../../../test/render";
import { DishRunEditor } from "./DishRunEditor";

// HS-227: a dish calculation named like a measurement id (here "m2") must not crash the editor.
function collidingDraft(): FormDraft {
  return {
    ...emptyDraft(),
    labForm: {
      name: "Lab form",
      description: "",
      questions: [
        {
          id: "dishes",
          type: "repeatable-group",
          label: "Naczynko",
          config: {
            count: 8,
            itemLabel: "Naczynko",
            questions: [
              { id: "m1", type: "number", label: "m1" },
              { id: "m2", type: "number", label: "m2" },
              { id: "m3", type: "number", label: "m3" },
            ],
          },
        },
      ],
      dishRun: {
        group: "dishes",
        maxDishes: 8,
        rules: [
          { target: "m2", label: "m2", limit: { kind: "absolute", value: 0.3 }, decimals: 1 },
        ],
        finals: ["m2"],
        calculations: [{ name: "m2", expression: "(m2 - m3) / (m2 - m1) * 100" }],
      },
    },
  } as FormDraft;
}

function Harness() {
  const form = useForm<FormDraft>({ initialValues: collidingDraft() });
  return <DishRunEditor form={form} />;
}

describe("DishRunEditor name collision", () => {
  it("renders without crashing when a dish calc name equals a measurement id", () => {
    expect(() => render(<Harness />)).not.toThrow();
  });

  it("flags the colliding name with an inline error instead of crashing", () => {
    render(<Harness />);
    expect(screen.getByText(/already a measurement/i)).toBeInTheDocument();
  });

  it("does not crash when two measurements share an id", () => {
    function DupMeasurements() {
      const draft = collidingDraft();
      const group = draft.labForm.questions[0];
      if (group.type === "repeatable-group") {
        // two measurements both named "m2"
        group.config.questions[0] = { id: "m2", type: "number", label: "m1" };
      }
      // give the dish calc a clean name so only the measurement collision remains
      draft.labForm.dishRun!.calculations[0] = {
        name: "Wtr",
        expression: "(m2 - m3) / m2 * 100",
      };
      draft.labForm.dishRun!.rules[0] = {
        target: "Wtr",
        label: "Wtr",
        limit: { kind: "absolute", value: 0.3 },
        decimals: 1,
      };
      draft.labForm.dishRun!.finals = ["Wtr"];
      const form = useForm<FormDraft>({ initialValues: draft });
      return <DishRunEditor form={form} />;
    }
    expect(() => render(<DupMeasurements />)).not.toThrow();
  });
});
