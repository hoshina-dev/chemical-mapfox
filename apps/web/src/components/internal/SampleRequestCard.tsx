"use client";

import { Card, Collapse, Group, Text, UnstyledButton } from "@mantine/core";
import { type AnswerValue, type FormDoc, FormRenderer } from "@repo/forms";
import { useTranslations } from "next-intl";
import { useState } from "react";

import readable from "./readableFields.module.css";

/**
 * What the client answered once for the whole sample (the client's details and the
 * sample's own questions), read-only. Each method's own answers sit on its card.
 * Closed at first: staff open it when they need it.
 */
export function SampleRequestCard({
  form,
  answers,
}: {
  form: FormDoc | null | undefined;
  answers: Record<string, unknown> | null | undefined;
}) {
  const t = useTranslations("staff.workspace");
  const [open, setOpen] = useState(false);
  if (!form || form.questions.length === 0) return null;
  return (
    <Card withBorder radius="md" padding="lg" className={readable.readable}>
      <UnstyledButton onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Group gap="xs" wrap="nowrap">
          <Text c="dimmed" w={12} ta="center" aria-hidden>
            {open ? "▾" : "▸"}
          </Text>
          <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
            {t("fromClient")}
          </Text>
        </Group>
      </UnstyledButton>
      <Collapse expanded={open}>
        <FormRenderer
          doc={form}
          initialValues={(answers ?? {}) as Record<string, AnswerValue>}
          readOnly
          fillDefaults={false}
        />
      </Collapse>
    </Card>
  );
}
