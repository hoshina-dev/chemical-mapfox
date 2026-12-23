"use client";

import { Card, Stack, Text } from "@mantine/core";
import { useTranslations } from "next-intl";

import { HintInput } from "@/components/internal/HintInput";

/** A requested method on the report: the standards staff can print under its name. */
export interface ReportMethod {
  templateId: string;
  name: string;
  /** Its standard dropdown's options (none when the method asks no standard). */
  options: string[];
  /** The standard the client chose ("" when none). */
  clientChoice: string;
}

type InputEvents = Pick<React.HTMLAttributes<HTMLElement>, "onMouseEnter" | "onMouseLeave" | "onFocus" | "onBlur">;

/**
 * The report page's Standards: each method's standard, printed under its name, the
 * client's choice to start with. Its dropdown offers the method's standards, the
 * client's marked.
 */
export function ReportStandardsCard({
  methods,
  values,
  onChange,
  inputEvents,
}: {
  methods: ReportMethod[];
  /** Standard per experiment template id. */
  values: Record<string, string>;
  onChange: (templateId: string, value: string) => void;
  /** Hover and focus on a method's input: outlines it on the preview (by template id). */
  inputEvents?: (templateId: string) => InputEvents;
}) {
  const t = useTranslations("staff.reportHeader");
  if (methods.length === 0) return null;
  return (
    <Card withBorder radius="md" padding="lg">
      <Stack gap="sm">
        <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
          {t("standards")}
        </Text>
        {methods.map((m) => (
          // outlined on the preview only while the input itself is pointed at
          <HintInput
            key={m.templateId}
            label={m.name}
            value={values[m.templateId] ?? ""}
            onChange={(value) => onChange(m.templateId, value)}
            hints={m.options.map((value) => ({
              value,
              sources: value === m.clientChoice ? [t("hint.clientChoice")] : [],
            }))}
            maxLength={300}
            inputEvents={inputEvents?.(m.templateId)}
          />
        ))}
      </Stack>
    </Card>
  );
}
