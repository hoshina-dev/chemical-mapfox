import { type FormDoc, FormRenderer } from "@repo/forms";
import { describe, expect, it } from "vitest";

import { SampleNumbers } from "./SampleNumbers";
import { render, screen } from "../../../test/render";

describe("SampleNumbers", () => {
  it("shows the report number and the order number", () => {
    render(<SampleNumbers reportNumber="35/26" orderNumber="Z/5/26" />);
    expect(screen.getByText("Report number")).toBeVisible();
    expect(screen.getByText("35/26")).toBeVisible();
    expect(screen.getByText("Order number")).toBeVisible();
    expect(screen.getByText("Z/5/26")).toBeVisible();
  });

  it("leaves out a number the ticket doesn't have", () => {
    render(<SampleNumbers reportNumber="35/26" orderNumber="" />);
    expect(screen.getByText("35/26")).toBeVisible();
    expect(screen.queryByText("Order number")).toBeNull();
  });

  it("renders nothing without numbers", () => {
    render(<SampleNumbers reportNumber={null} />);
    expect(screen.queryByText("Report number")).toBeNull();
    expect(screen.queryByText("Order number")).toBeNull();
  });

  it("wraps under the lab form's title on a narrow screen", () => {
    const doc = { name: "Lab form", questions: [] } as FormDoc;
    render(
      <FormRenderer
        doc={doc}
        readOnly
        titleAside={<SampleNumbers reportNumber="35/26" orderNumber="Z/5/26" />}
      />,
    );
    const title = screen.getByRole("heading", { name: "Lab form" });
    const number = screen.getByText("35/26");
    // The test viewport is phone-width (414px): the numbers go below the title, left-aligned.
    expect(number.getBoundingClientRect().top).toBeGreaterThan(title.getBoundingClientRect().bottom);
    expect(number.getBoundingClientRect().left).toBe(title.getBoundingClientRect().left);
  });
});
