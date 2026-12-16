"use client";

import { useLocalStorage } from "@mantine/hooks";
import { useTranslations } from "next-intl";
import type { CSSProperties } from "react";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import classes from "@/components/admin/staffListing.module.css";
import { CopyableId } from "@/components/internal/CopyableId";
import { LocalDateTime } from "@/components/LocalDateTime";
import { StatusChip } from "@/components/status/StatusChip";
import { StatusIcon, statusIconKind } from "@/components/status/StatusIcon";
import { UserAvatar } from "@/components/UserAvatar";
import {
  experimentRawPath,
  experimentWorkspacePath,
} from "@/lib/internal/routes";
import type { EnrichedTicket } from "@/lib/internal/experiments";
import { statusTranslationKey } from "@/lib/experiment/statusI18n";
import { statusMeta } from "@/lib/experiment/tickets";
import {
  DEFAULT_SORT,
  parseStoredSort,
  SORT_STORAGE_KEY,
  type Sort,
  type SortField,
} from "@/lib/internal/experimentSort";

type Group = "all" | "active" | "pending" | "done";

const PENDING_STATUSES = ["requested", "open", "received", "pending", "sample_received"];
// COMPLETED still needs staff: publish the report, close the ticket.
const ACTIVE_STATUSES = ["experimenting", "experiment_started", "in_progress", "finalizing", "completed"];
const DONE_STATUSES = [
  "results_submitted",
  "closed",
  "cancelled",
  "canceled",
];

const GROUP_FILTERS: {
  group: Group;
  labelKey: "all" | "active" | "pending" | "done";
  hintKey: "allHint" | "activeHint" | "pendingHint" | "doneHint";
  accent: string;
  bg: string;
}[] = [
  {
    group: "all",
    labelKey: "all",
    hintKey: "allHint",
    accent: "#343a40",
    bg: "#f8f9fa",
  },
  {
    group: "active",
    labelKey: "active",
    hintKey: "activeHint",
    accent: "#1864ab",
    bg: "#e7f5ff",
  },
  {
    group: "pending",
    labelKey: "pending",
    hintKey: "pendingHint",
    accent: "#c04a00",
    bg: "#fff4e6",
  },
  {
    group: "done",
    labelKey: "done",
    hintKey: "doneHint",
    accent: "#1a6b2a",
    bg: "#ebfbee",
  },
];

function sortKey(ticket: EnrichedTicket, field: SortField): string {
  switch (field) {
    case "experiment":
      return ticket.experimentTitle ?? ticket.sampleType ?? "";
    case "requester":
      return ticket.requester?.email ?? ticket.requester?.name ?? "";
    case "status":
      return statusMeta(ticket.status).label;
    case "createdAt":
      return ticket.createdAt ?? "";
    case "updatedAt":
      return ticket.updatedAt ?? "";
  }
}

function groupOf(status: string): Group {
  const s = status.toLowerCase();
  if (ACTIVE_STATUSES.includes(s)) return "active";
  if (PENDING_STATUSES.includes(s)) return "pending";
  if (DONE_STATUSES.includes(s)) return "done";
  return "all";
}

const SORTABLE: {
  field: SortField;
  columnKey: "experiment" | "requester" | "status" | "created" | "updated";
}[] = [
  { field: "experiment", columnKey: "experiment" },
  { field: "requester", columnKey: "requester" },
  { field: "status", columnKey: "status" },
  { field: "createdAt", columnKey: "created" },
  { field: "updatedAt", columnKey: "updated" },
];

export function AdminExperimentsView({ tickets }: { tickets: EnrichedTicket[] }) {
  const t = useTranslations("staff.experiments");
  const tStatus = useTranslations("status");
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [activeGroup, setActiveGroup] = useState<Group>("all");
  const [sort, setSort] = useLocalStorage<Sort>({
    key: SORT_STORAGE_KEY,
    defaultValue: DEFAULT_SORT,
    deserialize: parseStoredSort,
  });
  const { field: sortField, dir: sortDir } = sort;

  const counts = useMemo(() => {
    const result: Record<Group, number> = { all: tickets.length, active: 0, pending: 0, done: 0 };
    for (const ticket of tickets) {
      const g = groupOf(ticket.status);
      if (g !== "all") result[g]++;
    }
    return result;
  }, [tickets]);

  const statusOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const ticket of tickets) {
      if (!seen.has(ticket.status)) {
        const key = statusTranslationKey(ticket.status);
        const label =
          key && tStatus.has(key) ? tStatus(key) : statusMeta(ticket.status).label;
        seen.set(ticket.status, label);
      }
    }
    return [...seen.entries()].map(([value, label]) => ({ value, label }));
  }, [tickets, tStatus]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = tickets.filter((ticket) => {
      if (statusFilter) {
        if (ticket.status !== statusFilter) return false;
      } else if (activeGroup !== "all" && groupOf(ticket.status) !== activeGroup) {
        return false;
      }
      if (!q) return true;
      return [ticket.contextId, ticket.experimentTitle, ticket.sampleType, ticket.requester?.email, ticket.requester?.name].some(
        (v) => v?.toLowerCase().includes(q),
      );
    });
    const sorted = [...filtered].sort((a, b) =>
      sortKey(a, sortField).localeCompare(sortKey(b, sortField)),
    );
    return sortDir === "asc" ? sorted : sorted.reverse();
  }, [tickets, query, statusFilter, activeGroup, sortField, sortDir]);

  function toggleSort(field: SortField) {
    setSort((current) =>
      current.field === field
        ? { field, dir: current.dir === "asc" ? "desc" : "asc" }
        : { field, dir: "asc" },
    );
  }

  function selectGroup(group: Group) {
    setActiveGroup(group);
    setStatusFilter(null);
  }

  function selectStatus(status: string | null) {
    setStatusFilter(status);
    setActiveGroup("all");
  }

  return (
    <div className={classes.page}>
      <header className={classes.header}>
        <h1 className={classes.title}>{t("title")}</h1>
        <p className={classes.subtitle}>{t("subtitle")}</p>
      </header>

      <div
        className={classes.groupFilters}
        role="group"
        aria-label={t("filterGroupAriaLabel")}
      >
        {GROUP_FILTERS.map((filter) => {
          const active = statusFilter === null && activeGroup === filter.group;
          const filterStyle = active
            ? ({
                "--filter-accent": filter.accent,
                "--filter-bg": filter.bg,
              } as CSSProperties)
            : undefined;

          return (
            <button
              key={filter.group}
              type="button"
              className={`${classes.groupFilter}${active ? ` ${classes.groupFilterActive}` : ""}`}
              style={filterStyle}
              aria-pressed={active}
              onClick={() => selectGroup(filter.group)}
            >
              <span className={classes.groupFilterLabel}>
                {t(`filters.${filter.labelKey}`)}
              </span>
              <div className={classes.groupFilterRow}>
                <span className={classes.groupFilterCount}>{counts[filter.group]}</span>
              </div>
              <span className={classes.groupFilterHint}>
                {t(`filters.${filter.hintKey}`)}
              </span>
            </button>
          );
        })}
      </div>

      <div className={classes.panel}>
        <div className={classes.toolbar}>
          <input
            className={classes.search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchAriaLabel")}
          />
          <div className={classes.statusPills}>
            <button
              type="button"
              className={`${classes.statusPill}${statusFilter === null && activeGroup === "all" ? ` ${classes.statusPillActive}` : ""}`}
              onClick={() => selectStatus(null)}
            >
              {t("allStatuses")}
            </button>
            {statusOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`${classes.statusPill}${statusFilter === opt.value ? ` ${classes.statusPillActive}` : ""}`}
                onClick={() => selectStatus(opt.value)}
              >
                <StatusIcon kind={statusIconKind(opt.value)} size={11} />
                {opt.label}
              </button>
            ))}
          </div>
          <span className={classes.resultCount}>
            {t("experimentCount", {
              visible: visible.length,
              total: tickets.length,
            })}
          </span>
        </div>

        <div className={classes.tableWrap}>
          <table className={classes.table}>
            <thead className={classes.thead}>
              <tr>
                {SORTABLE.map(({ field, columnKey }) => (
                  <th
                    key={field}
                    onClick={() => toggleSort(field)}
                    className={`${classes.th}${sortField === field ? ` ${classes.thSorted}` : ""}`}
                  >
                    {t(`columns.${columnKey}`)}{" "}
                    <span aria-hidden style={{ opacity: sortField === field ? 1 : 0.4, fontSize: 10 }}>
                      {sortField === field ? (sortDir === "asc" ? "↑" : "↓") : "↕"}
                    </span>
                  </th>
                ))}
                <th className={classes.th}>{t("columns.contextId")}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((ticket) => {
                return (
                  <tr
                    key={ticket.contextId}
                    className={classes.row}
                    onClick={() => router.push(experimentWorkspacePath(ticket.contextId))}
                  >
                    <td style={{ padding: "12px 14px 12px 20px" }}>
                      <div style={{ fontWeight: 600, fontSize: "13.5px", marginBottom: 4 }}>
                        {ticket.experimentTitle ?? t("untitled")}
                        {ticket.progress.total > 0 && (
                          <span style={{ fontWeight: 400, color: "#868e96", marginLeft: 6 }}>
                            {ticket.progress.finished}/{ticket.progress.total}
                          </span>
                        )}
                      </div>
                      {ticket.sampleType && (
                        <span
                          style={{
                            display: "inline-flex",
                            padding: "1px 7px",
                            borderRadius: 3,
                            fontSize: 11,
                            fontWeight: 500,
                            background: "#f1f3f5",
                            color: "#495057",
                          }}
                        >
                          {ticket.sampleType}
                        </span>
                      )}
                    </td>
                    <td style={{ padding: "12px 14px" }}>
                      {ticket.requester ? (
                        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                          <UserAvatar
                            name={ticket.requester.name}
                            email={ticket.requester.email}
                            avatarUrl={ticket.requester.avatarUrl}
                            size={30}
                            radius="xl"
                          />
                          <div>
                            <div style={{ fontSize: 13, fontWeight: 500 }}>
                              {ticket.requester.name ?? ticket.requester.email ?? "—"}
                            </div>
                            <div style={{ fontSize: "11.5px", color: "#868e96" }}>
                              {ticket.requester.email}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <span style={{ fontSize: 13, color: "#868e96" }}>{ticket.userId ?? "—"}</span>
                      )}
                    </td>
                    <td style={{ padding: "12px 14px" }}>
                      <StatusChip status={ticket.status} variant="pill" size="xs" />
                    </td>
                    <td style={{ padding: "12px 14px", fontSize: 13 }}>
                      <LocalDateTime iso={ticket.createdAt} />
                    </td>
                    <td style={{ padding: "12px 14px", fontSize: 13 }}>
                      <LocalDateTime iso={ticket.updatedAt} />
                    </td>
                    <td style={{ padding: "12px 14px" }} onClick={(e) => e.stopPropagation()}>
                      <CopyableId
                        value={ticket.contextId}
                        size="xs"
                        href={experimentRawPath(ticket.contextId)}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {visible.length === 0 && (
          <div className={classes.empty}>
            <div className={classes.emptyTitle}>{t("emptyTitle")}</div>
            <div className={classes.emptyHint}>
              {tickets.length === 0 ? t("emptyNone") : t("emptyFiltered")}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
