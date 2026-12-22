import type { TicketEvent } from "@/lib/experiment-manager/client";

// The results table of a ticket's published report, as experiment-manager keeps it in
// the report_published event: what the PDF printed, so the client page shows the same.

export interface PublishedRow {
  label: string;
  value: string;
  unit: string;
}

/** One method: its name and norm (standard), and the results it printed. */
export interface PublishedSection {
  name: string;
  norm: string;
  /** Outside the accredited range: NA after the name. */
  na: boolean;
  rows: PublishedRow[];
}

const text = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * The sections of the latest published report, in print order. Null when the ticket
 * has no published report (or its event holds no table).
 */
export function publishedSections(events: TicketEvent[]): PublishedSection[] | null {
  const latest = events
    .filter((e) => e.type === "ticket.report_published")
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id - b.id)
    .at(-1);
  const sections = (latest?.data?.report as { sections?: unknown } | undefined)?.sections;
  if (!Array.isArray(sections)) return null;
  return sections.map((s) => ({
    name: text(s?.name),
    norm: text(s?.norm),
    na: s?.na === true,
    rows: (Array.isArray(s?.rows) ? s.rows : []).map((r: Record<string, unknown>) => ({
      label: text(r?.label),
      value: text(r?.value),
      unit: text(r?.unit),
    })),
  }));
}
