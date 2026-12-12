"use client";

import { Stack, Text } from "@mantine/core";
import { useTranslations } from "next-intl";

const SOURCES = [
  "client",
  "sample",
  "order",
  "dates",
  "staff",
  "results",
] as const;

/** Where each value of a published report comes from: the report previews' info tooltip. */
export function ReportSources() {
  const t = useTranslations("staff.reportForm.sources");
  return (
    <Stack gap={4}>
      <Text size="xs" fw={600}>
        {t("title")}
      </Text>
      {SOURCES.map((k) => (
        <Text key={k} size="xs">
          {t(k)}
        </Text>
      ))}
    </Stack>
  );
}
