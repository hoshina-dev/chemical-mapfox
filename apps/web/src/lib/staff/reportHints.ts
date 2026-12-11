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
  orderNumber: Hint[];
  receivedAt: Hint[];
  startedAt: Hint[];
  finishedAt: Hint[];
  issuedAt: Hint[];
  /** Text answers from the methods' lab forms, for the sample fields. */
  labValues: Hint[];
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

type Q = {
  id?: string;
  type?: string;
  label?: string;
  config?: { options?: { label: string; value: unknown }[] };
  questions?: Q[];
};

/** The text answers of one method's lab form: option labels for choices, strings as given. */
function labTexts(method: string, questions: Q[], values: Record<string, unknown>): [string, string][] {
  const out: [string, string][] = [];
  for (const q of questions) {
    if (!q.id) continue;
    const answer = values[q.id];
    if (q.type === "repeatable-group" && q.questions) {
      // A group child's answer is a list, one entry per repetition.
      for (const child of q.questions) {
        const list = child.id ? values[child.id] : undefined;
        if (Array.isArray(list)) {
          for (const v of list) out.push(...texts(method, child, v));
        }
      }
      continue;
    }
    out.push(...texts(method, q, answer));
  }
  return out;
}

function texts(method: string, q: Q, answer: unknown): [string, string][] {
  const source = `${method}: ${q.label ?? q.id}`;
  const one = (v: unknown): string => {
    const option = q.config?.options?.find((o) => o.value === v);
    if (option) return option.label;
    return typeof v === "string" ? v.trim() : "";
  };
  const list = Array.isArray(answer) ? answer : [answer];
  return list.map((v) => [one(v), source] as [string, string]).filter(([v]) => v !== "");
}

/**
 * Dropdown values for the report header, from the ticket's recorded states (check-in by
 * QR, method starts and finishes, earlier reports), its client's order numbers and its
 * methods' lab answers. Staff pick or type their own; nothing here is written anywhere.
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
  const sorted = [...events].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const at = (type: string) => sorted.filter((e) => e.type === type);

  const started = at("experiment.started").map(
    (e) => [reportDay(e.occurredAt), labels.started(method(e.experimentId))] as [string, string],
  );
  const finished = at("experiment.finished").map(
    (e) => [reportDay(e.occurredAt), labels.finished(method(e.experimentId))] as [string, string],
  );

  return {
    orderNumber: collect([
      [ticket.marcinClientSample, labels.thisTicket],
      ...[...clientOrderNumbers]
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .map((n) => [n, labels.otherTicket] as [string, string]),
    ]),
    receivedAt: collect([
      ...at("ticket.received").map((e) => [reportDay(e.occurredAt), labels.received] as [string, string]),
      [reportDay(ticket.receivedAt), labels.received],
      ...at("ticket.requested").map((e) => [reportDay(e.occurredAt), labels.requested] as [string, string]),
    ]),
    // the first start leads; the latest finish leads
    startedAt: collect(started),
    finishedAt: collect([
      ...[...finished].reverse(),
      ...at("ticket.completed")
        .reverse()
        .map((e) => [reportDay(e.occurredAt), labels.completed] as [string, string]),
    ]),
    issuedAt: collect([
      [reportDay(now.toISOString()), labels.today],
      ...at("ticket.report_published")
        .reverse()
        .map((e) => [reportDay(e.occurredAt), labels.published] as [string, string]),
    ]),
    labValues: collect(
      ticket.experiments.flatMap((e) => {
        const ctx = e.context as { labForm?: { questions?: Q[] }; values?: Record<string, unknown> };
        return labTexts(e.templateName, ctx.labForm?.questions ?? [], ctx.values ?? {});
      }),
    ),
  };
}
