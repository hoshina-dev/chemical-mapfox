"use client";

import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  Collapse,
  Grid,
  Group,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Textarea,
  UnstyledButton,
} from "@mantine/core";
import { IconChevronDown } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { publishReportAction } from "@/app/actions/experiment";
import { ReportPdfPreview } from "@/components/experiment/report/ReportPdfPreview";
import { ReportSources } from "@/components/experiment/report/ReportSources";
import { LinkButton } from "@/components/links";
import type { ReportHeader } from "@/lib/experiment-manager/client";
import type { Hint, ReportHints } from "@/lib/staff/reportHints";

/** As experiment-manager allows: the Zleceniodawca cell has room for no more. */
const MAX_ADDRESS_LINES = 4;

type TextKey = keyof Omit<ReportHeader, "client">;

/**
 * The report header staff fill in before publishing, beside a preview of the report it
 * prints. The preview redraws a moment after each change; nothing is stored until publish.
 */
export function ReportHeaderForm({
  contextId,
  initial,
  hints,
  notGiven,
  staffName,
  published,
  requester,
  hasClientInfo,
  previewUrl,
  workspaceHref,
}: {
  contextId: string;
  initial: ReportHeader;
  /** Dropdown values for the free-text fields, with where each came from. */
  hints: ReportHints;
  /** "Nie podano": the only value offered for the sampling date. */
  notGiven: string;
  /** The signed-in staff member's name: offered for Autoryzował. */
  staffName: string;
  published: boolean;
  /** Who requested the ticket, shown beside the client fields. */
  requester: string;
  /** Whether the client answered any of the sample questions the report prints. */
  hasClientInfo: boolean;
  previewUrl: string;
  workspaceHref: string;
}) {
  const t = useTranslations("staff.reportHeader");
  const tTicket = useTranslations("staff.lifecycle.ticket");
  const router = useRouter();
  const [header, setHeader] = useState<ReportHeader>(initial);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  // Rarely needed: closed unless staff open it to fill in or override the client.
  const [clientOpen, setClientOpen] = useState(false);
  // the field staff point at (focus wins over hover): outlined where it prints
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  // events of a field whose value prints at the layout box `key`
  const spot = (key: string) => ({
    onMouseEnter: () => setHovered(key),
    onMouseLeave: () => setHovered((h) => (h === key ? null : h)),
    onFocus: () => setFocused(key),
    // moving between inputs of the same field (the client card) keeps its outline
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        setFocused((f) => (f === key ? null : f));
      }
    },
  });

  const set = (key: TextKey) => (value: string) =>
    setHeader((h) => ({ ...h, [key]: value }));
  const setClient = (key: keyof ReportHeader["client"]) => (value: string) =>
    setHeader((h) => ({ ...h, client: { ...h.client, [key]: value } }));
  // Free text with a dropdown of values staff can pick from.
  const hinted = (key: TextKey, options: Hint[], maxLength: number, required = false) => (
    <Box {...spot(key.startsWith("authorized") ? "authorized" : key)}>
      <HintInput
        label={t(key)}
        value={header[key] ?? ""}
        onChange={set(key)}
        hints={options}
        maxLength={maxLength}
        required={required}
      />
    </Box>
  );
  const noteHint: Hint[] = [{ value: notGiven, sources: [] }];
  // an issued report names who authorized it; the preview draws without it
  const authorized = Boolean(header.authorizedBy?.trim() && header.authorizedRole?.trim());

  function publish() {
    // The first publish closes the ticket and emails the client: confirm every time.
    if (
      !window.confirm(
        tTicket(published ? "republishConfirm" : "publishConfirm"),
      )
    )
      return;
    setError(null);
    startTransition(async () => {
      const result = await publishReportAction(contextId, header);
      if (!result.success) {
        setError(result.error ?? null);
        return;
      }
      router.push(workspaceHref);
      router.refresh();
    });
  }

  return (
    <Grid gap="lg">
      <Grid.Col span={{ base: 12, md: 8 }}>
        <Box pos="sticky" top={16}>
          <ReportPdfPreview
            url={previewUrl}
            body={JSON.stringify(header)}
            hint={t("previewHint")}
            hintInfo={<ReportSources />}
            highlight={focused ?? hovered}
          />
        </Box>
      </Grid.Col>

      <Grid.Col span={{ base: 12, md: 4 }}>
        <Stack gap="md">
          {!hasClientInfo && (
            <Text c="red" size="sm" fw={500}>
              {t("noClientInfo")}
            </Text>
          )}
          <Card withBorder radius="md" padding="lg">
            <Stack gap="sm">
              <UnstyledButton
                onClick={() => setClientOpen((o) => !o)}
                aria-expanded={clientOpen}
              >
                <Group justify="space-between" wrap="nowrap">
                  <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
                    {t("client")}
                  </Text>
                  <IconChevronDown
                    size={16}
                    style={{
                      transform: clientOpen ? "rotate(180deg)" : undefined,
                      transition: "transform 150ms",
                    }}
                  />
                </Group>
              </UnstyledButton>
              <Collapse expanded={clientOpen}>
                <Stack gap="sm" {...spot("client")}>
                  <Text size="sm" c="dimmed">
                    {t("requestedBy", { who: requester })}
                  </Text>
                  <TextInput
                    label={t("clientName")}
                    value={header.client.name ?? ""}
                    onChange={(e) => setClient("name")(e.currentTarget.value)}
                    maxLength={300}
                  />
                  <Textarea
                    label={t("clientAddress")}
                    description={t("clientAddressHint")}
                    value={header.client.address ?? ""}
                    onChange={(e) =>
                      setClient("address")(
                        // the report's cell prints at most this many lines
                        e.currentTarget.value
                          .split("\n")
                          .slice(0, MAX_ADDRESS_LINES)
                          .join("\n"),
                      )
                    }
                    autosize
                    minRows={2}
                    maxRows={MAX_ADDRESS_LINES}
                    maxLength={500}
                  />
                  <TextInput
                    label={t("clientTaxId")}
                    value={header.client.taxId ?? ""}
                    onChange={(e) => setClient("taxId")(e.currentTarget.value)}
                    maxLength={50}
                  />
                </Stack>
              </Collapse>
            </Stack>
          </Card>

          <Card withBorder radius="md" padding="lg">
            <Stack gap="sm">
              <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
                {t("order")}
              </Text>
              <SimpleGrid cols={2} spacing="sm">
                {hinted("reportNumber", hints.reportNumber, 50)}
                {hinted("orderNumber", hints.orderNumber, 50)}
              </SimpleGrid>
              <SimpleGrid cols={2} spacing="sm">
                {hinted("receivedAt", hints.receivedAt, 50)}
                {hinted("startedAt", hints.startedAt, 50)}
                {hinted("finishedAt", hints.finishedAt, 50)}
                {hinted("issuedAt", hints.issuedAt, 50)}
              </SimpleGrid>
              <Text size="xs" c="dimmed">
                {t("datesHint")}
              </Text>
            </Stack>
          </Card>

          <Card withBorder radius="md" padding="lg">
            <Stack gap="sm">
              <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
                {t("sample")}
              </Text>
              <Box {...spot("sampleType")}>
                <TextInput
                  label={t("sampleType")}
                  value={header.sampleType ?? ""}
                  onChange={(e) => set("sampleType")(e.currentTarget.value)}
                  maxLength={300}
                />
              </Box>
              <Box {...spot("description")}>
                <Textarea
                  label={t("description")}
                  value={header.description ?? ""}
                  onChange={(e) => set("description")(e.currentTarget.value)}
                  autosize
                  minRows={2}
                  maxLength={2000}
                />
              </Box>
              {hinted("orderPurpose", [{ value: t("purposeOwn"), sources: [] }], 500)}
              {hinted("sampledBy", [{ value: t("byClient"), sources: [] }], 500)}
              {hinted("sampleCondition", [{ value: t("conditionOk"), sources: [] }], 500)}
              {hinted("samplingMethod", [], 500)}
              {hinted("samplingPlan", noteHint, 500)}
              {hinted("sampledAt", noteHint, 100)}
            </Stack>
          </Card>

          <Card withBorder radius="md" padding="lg">
            <Stack gap="sm">
              <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
                {t("authorized")}
              </Text>
              {hinted("authorizedBy", staffName ? [{ value: staffName, sources: [t("hint.you")] }] : [], 200, true)}
              {hinted("authorizedRole", [{ value: t("labManager"), sources: [] }], 200, true)}
              {!authorized && (
                <Text size="sm" c="red" fw={500}>
                  {t("authorizedMissing")}
                </Text>
              )}
            </Stack>
          </Card>

          {error && (
            <Alert
              color="red"
              variant="light"
              style={{ whiteSpace: "pre-line" }}
            >
              {error}
            </Alert>
          )}
          <Group justify="flex-end">
            <LinkButton href={workspaceHref} variant="default">
              {t("back")}
            </LinkButton>
            <Button loading={isPending} onClick={publish} disabled={!authorized}>
              {tTicket(published ? "republish" : "publish")}
            </Button>
          </Group>
        </Stack>
      </Grid.Col>
    </Grid>
  );
}

/**
 * A text field with a dropdown of suggested values, each shown with where it came from.
 * The dropdown always lists every value, not only ones matching what is typed.
 */
function HintInput({
  label,
  value,
  onChange,
  hints,
  maxLength,
  required,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hints: Hint[];
  maxLength: number;
  required?: boolean;
}) {
  const sources = new Map(hints.map((h) => [h.value, h.sources]));
  return (
    <Autocomplete
      label={label}
      value={value}
      onChange={onChange}
      data={hints.map((h) => h.value)}
      filter={({ options }) => options}
      maxLength={maxLength}
      withAsterisk={required}
      maxDropdownHeight={240}
      renderOption={({ option }) => (
        <Stack gap={0}>
          <Text size="sm">{option.value}</Text>
          {(sources.get(option.value) ?? []).length > 0 && (
            <Text size="xs" c="dimmed">
              {sources.get(option.value)?.join(" · ")}
            </Text>
          )}
        </Stack>
      )}
    />
  );
}
