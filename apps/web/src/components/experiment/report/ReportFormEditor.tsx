"use client";

import {
  ActionIcon,
  Alert,
  Box,
  Button,
  Combobox,
  Group,
  Paper,
  Stack,
  Text,
  TextInput,
  Tooltip,
  useCombobox,
} from "@mantine/core";
import { IconLock, IconPlus, IconX } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { saveReportTableAction } from "@/app/actions/report-form";
import { LinkButton } from "@/components/links";
import type { ReportForm, ReportRow } from "@/lib/experiment-manager/client";
import {
  addRow,
  DEFAULT_REPORT_PDF,
  editRow,
  type MethodResults,
  removeRow,
} from "@/lib/report/reportTable";

import { ReportFormPdf } from "./ReportFormPdf";
import { NothingOnPage, ReportEditorLayout } from "./ReportEditorLayout";
import { ReportSources } from "./ReportSources";

const AUTOSAVE_MS = 800;
const FLASH_MS = 2500;

type SaveStatus =
  | { kind: "idle" | "saving" | "saved" }
  | { kind: "error"; message: string };

/** A section with several rows prints each row's label: it cannot be saved without them. */
const missingLabels = (form: ReportForm) =>
  form.sections.some(
    (s) => s.rows.length > 1 && s.rows.some((r) => !r.label?.trim()),
  );

/**
 * The report's results table, one card per method: add a method's results with
 * "+ Add result" at the bottom of its card, give each a unit (and a label when the
 * method prints several rows), × removes one. A method shown on the web keeps its last
 * row (locked). Every change is saved shortly after and the preview on the left (drawn
 * by experiment-manager) reloads; focusing or hovering a row outlines it there. Turning the preview's page
 * shows the cards of the methods printed on it.
 * Changing the blank PDF (letterhead) saves the same way and leaves the table as it is.
 */
export function ReportFormEditor({
  sampleId,
  previewUrl,
  initialForm,
  pdfs,
  methods,
  sampleShown,
  methodsPath,
  samplesPath,
}: {
  sampleId: string;
  /** The report drawn with sample values from the saved table. */
  previewUrl: string;
  initialForm: ReportForm;
  /** The blank forms (PDFs) in report storage. */
  pdfs: string[];
  methods: MethodResults[];
  /** Whether clients can request this sample type at all. */
  sampleShown: boolean;
  /** Where this sample type's methods are shown or hidden. */
  methodsPath: string;
  /** Where sample types are shown or hidden. */
  samplesPath: string;
}) {
  const t = useTranslations("staff.reportForm");
  const [form, setForm] = useState<ReportForm>(initialForm);
  // Kept apart from the table: the table helpers rebuild it as sections only.
  const [pdf, setPdf] = useState(initialForm.pdf ?? DEFAULT_REPORT_PDF);
  const savedPdf = useRef(pdf);

  // --- autosave: one save at a time, the latest table wins; the preview follows ---
  const [status, setStatus] = useState<SaveStatus>({ kind: "idle" });
  const [previewVersion, setPreviewVersion] = useState(0);
  const dirty = useRef(false);
  const chain = useRef<Promise<void>>(Promise.resolve());
  // The table as last saved: a refused save puts it back, so the screen never shows
  // a table that is not stored (e.g. a removed row that had to stay).
  const saved = useRef<ReportForm>(initialForm);
  // The table flashes red when a change is undone, then fades back.
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(false), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flash]);
  useEffect(() => {
    // a blank label is marked on its field; the save waits until it is filled
    if (!dirty.current || missingLabels(form)) return;
    const timer = setTimeout(() => {
      dirty.current = false;
      setStatus({ kind: "saving" });
      const sent = form;
      const sentPdf = pdf;
      chain.current = chain.current.then(async () => {
        const result = await saveReportTableAction(sampleId, {
          ...sent,
          pdf: sentPdf,
        });
        if (result.success) {
          saved.current = sent;
          savedPdf.current = sentPdf;
          setStatus({ kind: "saved" });
          setPreviewVersion((v) => v + 1);
          return;
        }
        // A newer edit is already queued: let its save decide what stays.
        if (!dirty.current) {
          setForm(saved.current);
          setPdf(savedPdf.current);
        }
        setStatus({ kind: "error", message: result.error });
        setFlash(true);
      });
    }, AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [form, pdf, sampleId]);
  const update = (change: (prev: ReportForm) => ReportForm) => {
    dirty.current = true;
    setForm(change);
    setStatus((s) => (s.kind === "error" ? { kind: "idle" } : s));
  };

  // the row outlined in the preview ("templateId:result"): the one being edited, else hovered
  const [focused, setFocused] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  // a row just added: its label field takes the focus when the method prints labels
  const [added, setAdded] = useState<string | null>(null);

  const rowsOf = (id: string) =>
    form.sections.find((s) => s.template === id)?.rows ?? [];
  const anyHidden = methods.some((m) => !m.shown);

  return (
    <Stack gap="lg">
      <ReportFormPdf
        pdf={pdf}
        pdfs={pdfs}
        onChange={(name) => {
          dirty.current = true;
          setPdf(name);
          setStatus((s) => (s.kind === "error" ? { kind: "idle" } : s));
        }}
      />
      <ReportEditorLayout
        preview={{
          url: `${previewUrl}?v=${previewVersion}`,
          hint: t("previewHint"),
          hintInfo: <ReportSources />,
          highlight: focused ?? hovered,
        }}
        header={
          <Stack gap="sm">
            <Group justify="space-between" mih={28} wrap="nowrap">
              <Text size="sm" fw={600}>
                {t("table")}
              </Text>
              <Text size="sm" c="dimmed" aria-live="polite">
                {status.kind === "saving"
                  ? t("saving")
                  : status.kind === "saved"
                    ? t("saved")
                    : null}
              </Text>
            </Group>

            {!sampleShown && (
              <Group justify="space-between" gap="xs" wrap="nowrap">
                <Text size="sm" c="dimmed">
                  {t("sampleNotShown")}
                </Text>
                <LinkButton
                  href={samplesPath}
                  size="compact-xs"
                  variant="light"
                >
                  {t("showSample")}
                </LinkButton>
              </Group>
            )}

            {status.kind === "error" && (
              <Alert
                color="red"
                variant="light"
                title={t("notSaved")}
                style={{ whiteSpace: "pre-line" }}
                withCloseButton
                onClose={() => setStatus({ kind: "idle" })}
              >
                {status.message}
              </Alert>
            )}
          </Stack>
        }
      >
        {({ on }) => {
          // a method's card is where it prints; one not printed yet, where the table ends
          const here = methods.filter((m) =>
            rowsOf(m.id).length > 0 ? on(m.id) : on("authorized"),
          );
          if (methods.length === 0)
            return (
              <Text size="sm" c="dimmed">
                {t("noExperiments")}
              </Text>
            );
          if (here.length === 0) return <NothingOnPage />;
          return (
            <>
              <Stack
                gap="sm"
                style={{
                  // flashes red when a refused change is undone, then fades
                  outline: `1px solid ${flash ? "var(--mantine-color-red-filled)" : "transparent"}`,
                  outlineOffset: 4,
                  transition: "outline-color 1s ease-out",
                  borderRadius: "var(--mantine-radius-md)",
                }}
              >
                {here.map((m) => (
                  <MethodCard
                    key={m.id}
                    method={m}
                    rows={rowsOf(m.id)}
                    focusLabel={added}
                    onAdd={(result) => {
                      update((f) => addRow(f, m.id, result));
                      setAdded(`${m.id}:${result}`);
                    }}
                    onEdit={(result, change) =>
                      update((f) => editRow(f, m.id, result, change))
                    }
                    onRemove={(result) =>
                      update((f) => removeRow(f, m.id, result))
                    }
                    onFocusRow={setFocused}
                    onHoverRow={setHovered}
                  />
                ))}
              </Stack>

              {anyHidden && (
                <LinkButton
                  href={methodsPath}
                  size="compact-sm"
                  variant="subtle"
                >
                  {t("showMethods")}
                </LinkButton>
              )}
            </>
          );
        }}
      </ReportEditorLayout>
    </Stack>
  );
}

/** One method: its rows in the report table and "+ Add result" for the ones left. */
function MethodCard({
  method,
  rows,
  focusLabel,
  onAdd,
  onEdit,
  onRemove,
  onFocusRow,
  onHoverRow,
}: {
  method: MethodResults;
  rows: ReportRow[];
  /** The row ("templateId:result") whose label field should take the focus. */
  focusLabel: string | null;
  onAdd: (result: string) => void;
  onEdit: (result: string, change: Partial<ReportRow>) => void;
  onRemove: (result: string) => void;
  onFocusRow: (key: string | null) => void;
  onHoverRow: (key: string | null) => void;
}) {
  const t = useTranslations("staff.reportForm");
  // one row prints on the method's own line (name and norm): no label
  const labelled = rows.length > 1;
  // shown on the web: keeps at least one row (the server refuses it too)
  const locked = method.shown && rows.length === 1;
  const left = method.results.filter(
    (r) => !rows.some((row) => row.result === r),
  );

  return (
    <Paper
      withBorder
      p="sm"
      // the outline only goes when the pointer or focus leaves the card: moving between
      // its rows (through the gaps between them) keeps the method's heading outlined
      onMouseLeave={() => onHoverRow(null)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          onFocusRow(null);
        }
      }}
    >
      <Stack gap={6}>
        <Group justify="space-between" gap="xs" wrap="nowrap" align="baseline">
          <Text size="sm" fw={600}>
            {method.name}
          </Text>
          <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
            {[
              rows.length === 0
                ? null
                : labelled
                  ? t("manyRows", { count: rows.length })
                  : t("oneRow"),
              method.shown ? null : t("hidden"),
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </Group>
        {method.shown && rows.length === 0 && (
          // the server refuses such a table; shown only if one exists from before
          <Text size="xs" c="red" fw={500}>
            {t("shownNeedsRow")}
          </Text>
        )}

        {rows.map((row) => {
          const key = `${method.id}:${row.result}`;
          const outline = { onFocus: () => onFocusRow(key) };
          return (
            <Group
              key={row.result}
              gap={6}
              wrap="nowrap"
              align="flex-start"
              onMouseEnter={() => onHoverRow(key)}
            >
              <Text
                size="xs"
                c="dimmed"
                ff="monospace"
                w={96}
                pt={6}
                truncate
                title={row.result}
              >
                {row.result}
              </Text>
              {/* same columns either way: the label cell stays when it is not used */}
              <Box style={{ flex: 1 }}>
                {labelled && (
                  <TextInput
                    aria-label={t("labelFor", { result: row.result })}
                    placeholder={t("labelPlaceholder")}
                    value={row.label ?? ""}
                    onChange={(e) =>
                      onEdit(row.result, { label: e.currentTarget.value })
                    }
                    error={!row.label?.trim() ? t("labelRequired") : undefined}
                    autoFocus={focusLabel === key}
                    size="xs"
                    {...outline}
                  />
                )}
              </Box>
              <TextInput
                aria-label={t("unitFor", { result: row.result })}
                placeholder={t("unit")}
                value={row.unit ?? ""}
                onChange={(e) =>
                  onEdit(row.result, { unit: e.currentTarget.value })
                }
                size="xs"
                w={72}
                {...outline}
              />
              {locked ? (
                <Tooltip label={t("lockedRow")} withArrow>
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    aria-label={t("lockedRow")}
                    data-disabled
                    onClick={(e) => e.preventDefault()}
                    mt={2}
                  >
                    <IconLock size={14} />
                  </ActionIcon>
                </Tooltip>
              ) : (
                <ActionIcon
                  variant="subtle"
                  color="red"
                  aria-label={t("remove", { label: row.label || row.result })}
                  onClick={() => onRemove(row.result)}
                  mt={2}
                >
                  <IconX size={14} />
                </ActionIcon>
              )}
            </Group>
          );
        })}

        {method.results.length === 0 ? (
          <Text size="xs" c="dimmed">
            {t("noResults")}
          </Text>
        ) : (
          left.length > 0 && <AddResult results={left} onAdd={onAdd} />
        )}
      </Stack>
    </Paper>
  );
}

/**
 * "+ Add result": a searchable list of the method's results not in the table yet. It
 * stays open after a pick, since several are often added together.
 */
function AddResult({
  results,
  onAdd,
}: {
  results: string[];
  onAdd: (result: string) => void;
}) {
  const t = useTranslations("staff.reportForm");
  const [search, setSearch] = useState("");
  const combobox = useCombobox({
    onDropdownClose: () => {
      combobox.resetSelectedOption();
      setSearch("");
    },
    onDropdownOpen: () => combobox.focusSearchInput(),
  });
  const shown = results.filter((r) =>
    r.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <Combobox
      store={combobox}
      width={260}
      position="bottom-start"
      onOptionSubmit={(result) => {
        onAdd(result);
        setSearch("");
      }}
    >
      <Combobox.Target withAriaAttributes={false}>
        <Button
          variant="subtle"
          size="compact-xs"
          leftSection={<IconPlus size={14} />}
          onClick={() => combobox.toggleDropdown()}
          style={{ alignSelf: "flex-start" }}
        >
          {t("addResult")}
        </Button>
      </Combobox.Target>
      <Combobox.Dropdown>
        <Combobox.Search
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
          placeholder={t("searchResults")}
        />
        <Combobox.Options mah={220} style={{ overflowY: "auto" }}>
          {shown.length === 0 ? (
            <Combobox.Empty>{t("noMatch")}</Combobox.Empty>
          ) : (
            shown.map((r) => (
              <Combobox.Option value={r} key={r}>
                <Text size="sm" ff="monospace">
                  {r}
                </Text>
              </Combobox.Option>
            ))
          )}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}
