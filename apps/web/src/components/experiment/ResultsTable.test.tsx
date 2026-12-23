import { describe, expect, it } from "vitest";

import { RequestedMethods } from "./RequestedMethods";
import { ResultsTable } from "./ResultsTable";
import { render, screen } from "../../../test/render";

describe("ResultsTable", () => {
  it("prints a one-result method on its own row and a several-result one under a heading, NA after a method outside its range", () => {
    render(
      <ResultsTable
        sections={[
          {
            name: "Zawartość popiołu",
            norm: "PN-ISO 1171:2002",
            na: true,
            rows: [{ label: "A", value: "5,2", unit: "%" }],
          },
          {
            name: "Ciepło spalania",
            norm: "PN-ISO 1928:2020-05",
            na: false,
            rows: [
              { label: "Qs", value: "28450", unit: "kJ/kg" },
              { label: "Qi", value: "27210", unit: "kJ/kg" },
            ],
          },
        ]}
      />,
    );
    for (const h of ["Test / Method", "Result", "Unit"])
      expect(screen.getByRole("columnheader", { name: h })).toBeVisible();

    const rows = screen
      .getAllByRole("row")
      .slice(1)
      .map((r) => r.textContent);
    expect(rows).toEqual([
      "Zawartość popiołuNAPN-ISO 1171:20025,2%", // outside its accredited range: NA after the name
      "Ciepło spalaniaPN-ISO 1928:2020-05",
      "Qs28450kJ/kg",
      "Qi27210kJ/kg",
    ]);
    // a one-result method prints its name, not the row's label (as the PDF)
    expect(screen.queryByText("A")).toBeNull();
  });
});

describe("RequestedMethods", () => {
  const methods = [
    {
      id: "1",
      name: "Zawartość popiołu",
      norm: "PN-ISO 1171:2002",
      status: "FINISHED" as const,
    },
    { id: "2", name: "Zawartość chloru", norm: "", status: "PENDING" as const },
  ];

  it("lists the methods with their standards and no results", () => {
    render(<RequestedMethods methods={methods} showStatus />);
    expect(screen.getByText("Zawartość popiołu")).toBeVisible();
    expect(screen.getByText("PN-ISO 1171:2002")).toBeVisible();
    // a finished method still reads "In progress" until the report is published
    expect(screen.getByText("In progress")).toBeVisible();
    expect(screen.getByText("Not started")).toBeVisible();
  });

  it("shows no status for a cancelled request", () => {
    render(<RequestedMethods methods={methods} showStatus={false} />);
    expect(screen.queryByText("In progress")).toBeNull();
    expect(screen.queryByText("Not started")).toBeNull();
  });
});
