import { Group, Stack, Text } from "@mantine/core";
import { useTranslations } from "next-intl";

/**
 * The ticket's two numbers (experiment-manager assigns both when the ticket is created),
 * so lab staff can match the page to the physical sample while working:
 * report number "n/yy" and order number "Z/n/yy". Plain text, nothing to click.
 */
export function SampleNumbers({
  reportNumber,
  orderNumber,
}: {
  reportNumber?: string | null;
  orderNumber?: string | null;
}) {
  const t = useTranslations("staff.workspace.sampleNumbers");
  const items = [
    { label: t("reportNumber"), value: reportNumber },
    { label: t("orderNumber"), value: orderNumber },
  ].filter((item): item is { label: string; value: string } => !!item.value);
  if (items.length === 0) return null;

  return (
    <Group gap="xl" wrap="nowrap" align="flex-start">
      {items.map((item) => (
        <Stack key={item.label} gap={2}>
          <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
            {item.label}
          </Text>
          <Text ff="monospace" fz={17} fw={600}>
            {item.value}
          </Text>
        </Stack>
      ))}
    </Group>
  );
}
