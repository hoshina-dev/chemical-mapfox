import { Card, Group, Stack, Text } from "@mantine/core";
import { useTranslations } from "next-intl";

import type { ExperimentStatus } from "@/lib/experiment-manager/client";

export interface RequestedMethod {
  id: string;
  name: string;
  /** The method's standard (its description); empty when it has none. */
  norm: string;
  status: ExperimentStatus;
}

/**
 * The methods the client requested, before the report is published: names and
 * standards only, with no lab values. A started or finished method reads "In progress"
 * (staff can reopen a finished one until the report is published).
 */
export function RequestedMethods({
  methods,
  showStatus,
}: {
  methods: RequestedMethod[];
  /** False for a cancelled request. */
  showStatus: boolean;
}) {
  const t = useTranslations("experiment.detail.methods");
  return (
    <Card withBorder radius="md" padding="lg">
      <Text size="xs" c="dimmed" tt="uppercase" fw={600} mb="md">
        {t("title")}
      </Text>
      <Stack gap="md">
        {methods.map((m) => (
          <Group key={m.id} justify="space-between" align="flex-start" wrap="nowrap" gap="md">
            <div>
              <Text fz="md" fw={500}>
                {m.name}
              </Text>
              {m.norm && (
                <Text fz="sm" c="dimmed">
                  {m.norm}
                </Text>
              )}
            </div>
            {showStatus && (
              <Text fz="sm" c="dimmed" style={{ whiteSpace: "nowrap" }}>
                {m.status === "PENDING" ? t("notStarted") : t("inProgress")}
              </Text>
            )}
          </Group>
        ))}
      </Stack>
    </Card>
  );
}
