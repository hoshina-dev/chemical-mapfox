"use client";

import { Button, Group, Menu, Text } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { useTranslations } from "next-intl";

/**
 * The blank form (letterhead) the report prints on: one of the PDFs in report storage.
 * Changing it only swaps the PDF; the results table stays as it is.
 */
export function ReportFormPdf({
  pdf,
  pdfs,
  onChange,
}: {
  pdf: string;
  /** The PDFs in report storage. */
  pdfs: string[];
  onChange: (pdf: string) => void;
}) {
  const t = useTranslations("staff.reportForm");
  return (
    <Group gap="sm">
      <Text size="sm" fw={500}>
        {t("fileLabel")}
      </Text>
      <Text size="sm">{pdf}</Text>
      {!pdfs.includes(pdf) && (
        <Text c="red" size="sm" fw={500}>
          {t("pdfMissing")}
        </Text>
      )}
      <Menu position="bottom-start" withinPortal>
        <Menu.Target>
          <Button variant="default" size="xs" disabled={pdfs.length === 0}>
            {t("changeFile")}
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          {pdfs.map((name) => (
            <Menu.Item
              key={name}
              onClick={() => name !== pdf && onChange(name)}
              rightSection={name === pdf ? <IconCheck size={14} /> : null}
            >
              {name}
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
    </Group>
  );
}
