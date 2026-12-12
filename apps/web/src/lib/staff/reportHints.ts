import type { Ticket, TicketEvent } from "@/lib/experiment-manager/client";

/** One dropdown value for a report header field and where it came from. */
export interface Hint {
  value: string;
  /** Why it is offered, e.g. "Sample checked in (QR)"; several when sources agree. */
  sources: string[];
}

/** The labels hints are shown with, already translated. */
export interface HintLabels {
  requested: string;
  received: string;
  started: (method: string) => string;
  finished: (method: string) => string;
  completed: string;
  published: string;
  today: string;
  thisTicket: string;
  otherTicket: string;
}

export interface ReportHints {
  reportNumber: Hint[];
  orderNumber: Hint[];
  receivedAt: Hint[];
  startedAt: Hint[];
  finishedAt: Hint[];
  issuedAt: Hint[];
}

/** dd.mm.yyyy in the lab's time zone, as the report prints dates. */
export const reportDay = (iso: string | null | undefined): string =>
  iso
    ? new Intl.DateTimeFormat("pl-PL", {
        timeZone: "Europe/Warsaw",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }).format(new Date(iso))
    : "";

/** Merges hints with the same value, keeping first-seen order. */
function collect(pairs: [string, string][]): Hint[] {
  const out = new Map<string, Hint>();
  for (const [value, source] of pairs) {
    if (!value) continue;
    const hint = out.get(value) ?? { value, sources: [] };
    if (!hint.sources.includes(source)) hint.sources.push(source);
    out.set(value, hint);
  }
  return [...out.values()];
}

/**
 * Dropdown values for the report header, from the ticket's recorded states (check-in by
 * QR, method starts and finishes, earlier reports) and its client's order numbers. Staff pick or type their own; nothing here is written anywhere.
 */
export function reportHints(
  ticket: Ticket,
  events: TicketEvent[],
  clientOrderNumbers: string[],
  labels: HintLabels,
  now: Date = new Date(),
): ReportHints {
  const method = (experimentId: string | null) =>
    ticket.experiments.find((e) => e.id === experimentId)?.templateName ?? "";
  // oldest first, whatever order they came in
  const sorted = [...events].sort((a, b) =>
    a.occurredAt.localeCompare(b.occurredAt),
  );
  const at = (type: string) => sorted.filter((e) => e.type === type);

  const started = at("experiment.started").map(
    (e) =>
      [reportDay(e.occurredAt), labels.started(method(e.experimentId))] as [
        string,
        string,
      ],
  );
  const finished = at("experiment.finished").map(
    (e) =>
      [reportDay(e.occurredAt), labels.finished(method(e.experimentId))] as [
        string,
        string,
      ],
  );

  return {
    // both numbers come from marcin_records
    reportNumber: collect([[ticket.marcinOrder, labels.thisTicket]]),
    orderNumber: collect([
      [ticket.marcinClientSample, labels.thisTicket],
      ...[...clientOrderNumbers]
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .map((n) => [n, labels.otherTicket] as [string, string]),
    ]),
    receivedAt: collect([
      ...at("ticket.received").map(
        (e) => [reportDay(e.occurredAt), labels.received] as [string, string],
      ),
      [reportDay(ticket.receivedAt), labels.received],
      ...at("ticket.requested").map(
        (e) => [reportDay(e.occurredAt), labels.requested] as [string, string],
      ),
    ]),
    // the first start leads; the latest finish leads
    startedAt: collect(started),
    finishedAt: collect([
      ...[...finished].reverse(),
      ...at("ticket.completed")
        .reverse()
        .map(
          (e) =>
            [reportDay(e.occurredAt), labels.completed] as [string, string],
        ),
    ]),
    issuedAt: collect([
      [reportDay(now.toISOString()), labels.today],
      ...at("ticket.report_published")
        .reverse()
        .map(
          (e) =>
            [reportDay(e.occurredAt), labels.published] as [string, string],
        ),
    ]),
  };
}
