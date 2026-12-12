import { describe, expect, it } from "vitest";

import type { Ticket, TicketEvent } from "@/lib/experiment-manager/client";

import { reportDay, reportHints, type HintLabels } from "./reportHints";

const labels: HintLabels = {
  requested: "Requested",
  received: "Checked in",
  started: (m) => `${m} started`,
  finished: (m) => `${m} finished`,
  completed: "Completed",
  published: "Issued",
  today: "Today",
  thisTicket: "This",
  otherTicket: "Other",
};

const ev = (
  type: string,
  occurredAt: string,
  experimentId: string | null = null,
) =>
  ({
    id: 0,
    type,
    experimentId,
    actorUserId: "u",
    occurredAt,
    data: {},
  }) as TicketEvent;

const ticket = {
  marcinOrder: "29/26",
  marcinClientSample: "Z/4/26",
  receivedAt: "2026-12-02T09:00:00Z",
  experiments: [
    {
      id: "e1",
      templateName: "Ash",
      context: {
        labForm: {
          questions: [
            { id: "cond", type: "text", label: "Condition" },
            { id: "mass", type: "number", label: "Mass" },
            {
              id: "how",
              type: "select-string",
              label: "How",
              config: { options: [{ label: "PN-G-04502", value: "pn" }] },
            },
            {
              id: "runs",
              type: "repeatable-group",
              label: "Runs",
              questions: [{ id: "note", type: "text", label: "Note" }],
            },
          ],
        },
        values: {
          cond: "bez zastrzeżeń",
          mass: 1.2,
          how: "pn",
          note: ["ok", "bez zastrzeżeń"],
        },
      },
    },
    { id: "e2", templateName: "Moisture", context: {} },
  ],
} as unknown as Ticket;

describe("reportHints", () => {
  const events = [
    ev("experiment.finished", "2026-12-05T10:00:00Z", "e1"),
    ev("ticket.requested", "2026-12-01T10:00:00Z"),
    ev("ticket.received", "2026-12-02T09:00:00Z"),
    ev("experiment.started", "2026-12-03T10:00:00Z", "e1"),
    ev("experiment.started", "2026-12-04T10:00:00Z", "e2"),
    ev("experiment.finished", "2026-12-06T10:00:00Z", "e2"),
    ev("ticket.completed", "2026-12-06T10:00:01Z"),
  ];
  const h = reportHints(
    ticket,
    events,
    ["Z/10/26", "Z/2/26"],
    labels,
    new Date("2026-12-11T10:00:00Z"),
  );

  it("leads each date with the step it reads", () => {
    expect(h.receivedAt).toEqual([
      { value: "02.12.2026", sources: ["Checked in"] },
      { value: "01.12.2026", sources: ["Requested"] },
    ]);
    expect(h.startedAt.map((x) => x.value)).toEqual([
      "03.12.2026",
      "04.12.2026",
    ]);
    expect(h.finishedAt[0]).toEqual({
      value: "06.12.2026",
      sources: ["Moisture finished", "Completed"],
    });
    expect(h.issuedAt).toEqual([{ value: "11.12.2026", sources: ["Today"] }]);
  });

  it("offers the ticket's sequence number as the report number", () => {
    expect(h.reportNumber).toEqual([{ value: "29/26", sources: ["This"] }]);
  });

  it("offers the ticket's order number first, then the client's others", () => {
    expect(h.orderNumber.map((x) => x.value)).toEqual([
      "Z/4/26",
      "Z/2/26",
      "Z/10/26",
    ]);
  });

  it("prints days in Warsaw time", () => {
    expect(reportDay("2026-12-31T23:30:00Z")).toBe("01.01.2027");
  });
});
