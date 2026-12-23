import { describe, expect, it, vi } from "vitest";

import { CrossOutChoice } from "./CrossOutChoice";
import { fireEvent, render, screen } from "../../../test/render";

const options: [
  { word: string; cross: "collected" | "delivered" },
  { word: string; cross: "collected" | "delivered" },
] = [
  { word: "pobranych", cross: "collected" },
  { word: "dostarczonych", cross: "delivered" },
];

describe("CrossOutChoice", () => {
  it("crosses out nothing until staff pick", () => {
    render(
      <CrossOutChoice
        label="Samples"
        options={options}
        value={undefined}
        onChange={() => {}}
      />,
    );
    for (const w of ["pobranych", "dostarczonych"]) {
      expect(
        getComputedStyle(screen.getByText(w)).textDecoration,
      ).not.toContain("line-through");
    }
  });

  it("picking a word crosses out the other one", () => {
    const onChange = vi.fn();
    render(
      <CrossOutChoice
        label="Samples"
        options={options}
        value={undefined}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByText("dostarczonych"));
    expect(onChange).toHaveBeenCalledWith("collected");
  });

  it("shows the crossed-out word crossed out", () => {
    render(
      <CrossOutChoice
        label="Samples"
        options={options}
        value="collected"
        onChange={() => {}}
      />,
    );
    expect(
      screen.getByText("pobranych").style.textDecoration ||
        screen.getByText("pobranych").getAttribute("style"),
    ).toContain("line-through");
    expect(
      screen.getByText("dostarczonych").getAttribute("style") ?? "",
    ).not.toContain("line-through");
  });
});
