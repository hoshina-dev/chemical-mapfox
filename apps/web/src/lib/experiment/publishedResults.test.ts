import { describe, expect, it } from "vitest";

import type { TicketEvent } from "@/lib/experiment-manager/client";

import { publishedSections } from "./publishedResults";

const event = (
  id: number,
  type: string,
  occurredAt: string,
  data: Record<string, unknown>,
): TicketEvent => ({
  id,
  type,
  experimentId: null,
  actorUserId: "staff",
  occurredAt,
  data,
});

const report = (value: string) => ({
  report: {
    number: "29/26",
    sections: [
      {
        name: "Zawartość popiołu",
        norm: "PN-ISO 1171:2002",
        rows: [{ label: "A", value, unit: "%" }],
      },
    ],
  },
});

describe("publishedSections", () => {
  it("is null without a published report", () => {
    expect(
      publishedSections([
        event(1, "ticket.requested", "2026-12-01T10:00:00Z", {}),
      ]),
    ).toBeNull();
  });

  it("takes the table of the latest publish", () => {
    const sections = publishedSections([
      event(
        5,
        "ticket.report_published",
        "2026-12-02T10:00:00Z",
        report("2,0"),
      ),
      event(
        3,
        "ticket.report_published",
        "2026-12-01T10:00:00Z",
        report("1,0"),
      ),
    ]);
    expect(sections).toEqual([
      {
        name: "Zawartość popiołu",
        norm: "PN-ISO 1171:2002",
        na: false,
        rows: [{ label: "A", value: "2,0", unit: "%" }],
      },
    ]);
  });

  it("reads missing fields as empty text", () => {
    const sections = publishedSections([
      event(1, "ticket.report_published", "2026-12-01T10:00:00Z", {
        report: { sections: [{ name: "X", rows: [{ value: "5" }] }] },
      }),
    ]);
    expect(sections).toEqual([
      {
        name: "X",
        norm: "",
        na: false,
        rows: [{ label: "", value: "5", unit: "" }],
      },
    ]);
  });

  it("marks a method outside its accredited range", () => {
    const sections = publishedSections([
      event(1, "ticket.report_published", "2026-12-01T10:00:00Z", {
        report: { sections: [{ name: "X", na: true, rows: [] }] },
      }),
    ]);
    expect(sections?.[0]?.na).toBe(true);
  });

  it("is null when the event holds no table", () => {
    expect(
      publishedSections([
        event(1, "ticket.report_published", "2026-12-01T10:00:00Z", {
          report: {},
        }),
      ]),
    ).toBeNull();
  });
});
