"use client";

import { Button, CopyButton, Flex, TextInput } from "@mantine/core";
import { useTranslations } from "next-intl";

export function ConnectorUrlField({ url }: { url: string }) {
  const t = useTranslations("docs.staff.aiAssistants.sections.connect");
  const common = useTranslations("common");

  return (
    <Flex gap="xs" align="flex-end">
      <TextInput label={t("urlLabel")} value={url} readOnly flex={1} miw={0} />
      <CopyButton value={url}>
        {({ copied, copy }) => (
          <Button variant="default" onClick={copy} aria-live="polite">
            {copied ? common("copied") : common("copy")}
          </Button>
        )}
      </CopyButton>
    </Flex>
  );
}
