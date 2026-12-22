"use client";

import {
  Badge,
  Card,
  Group,
  Stack,
  Table,
  TableTbody,
  TableTd,
  TableTh,
  TableThead,
  TableTr,
  Tabs,
  Text,
  Title,
} from "@mantine/core";
import { FormRenderer } from "@repo/forms";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { SessionUser } from "@/lib/auth/definitions";
import { experimentStandard, STANDARD_QUESTION_ID } from "@/lib/experiment/specialQuestions";
import type { ExperimentState } from "@/lib/experiment/templates";

import { LabFormEditor } from "./collab/LabFormEditor";
import readable from "./readableFields.module.css";

/** When present, the Lab form tab becomes a live collaborative editor. */
export interface EditableConfig {
  contextId: string;
  currentUser: SessionUser;
  /** Submit-to-final-stage is only valid from the EXPERIMENTING status. */
  canSubmit: boolean;
}

function formatResult(result: unknown): string {
  if (result === undefined || result === null || result === "") return "—";
  if (typeof result === "object") return JSON.stringify(result);
  return String(result);
}

export function ExperimentStateView({
  state,
  editable,
  labFormAside,
  methodName,
}: {
  state: ExperimentState;
  editable?: EditableConfig;
  /** Shown beside the lab form's title (the ticket's sample numbers). */
  labFormAside?: ReactNode;
  /** Captions the method's client card (the sample-wide answers have their own card). */
  methodName?: string;
}) {
  const t = useTranslations("staff.experimentState");
  const { template } = state;
  const calculations = Object.entries(template.calculations);
  const hasClientForm = template.clientForm.questions.length > 0;
  // the standard the method is tested by: the client's answer, else the dropdown's
  // default (a request made without one still has it, as the report prints)
  const standard = experimentStandard({ clientForm: template.clientForm, values: state.values });
  const clientValues = standard ? { ...state.values, [STANDARD_QUESTION_ID]: standard } : state.values;

  return (
    <Stack gap="lg">
      {!state.valid && (
        <Text size="sm" c="orange">
          {t("invalidSchema")}
        </Text>
      )}

      {/* What the client asked for this method (its standard among it): first, above the
          lab work, so staff read it before they start. */}
      {hasClientForm && (
        <Card withBorder radius="md" padding="lg" className={readable.readable}>
          <Stack gap="sm">
            {methodName && (
              <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
                {t("methodRequest", { method: methodName })}
              </Text>
            )}
            <FormRenderer
              doc={template.clientForm}
              initialValues={clientValues}
              readOnly
              fillDefaults={false}
            />
          </Stack>
        </Card>
      )}

      <Tabs defaultValue="lab">
        <Tabs.List>
          <Tabs.Tab value="lab">{t("tabs.lab")}</Tabs.Tab>
          {calculations.length > 0 && (
            <Tabs.Tab
              value="calculations"
              rightSection={
                <Badge size="xs" variant="light" circle>
                  {calculations.length}
                </Badge>
              }
            >
              {t("tabs.calculations")}
            </Tabs.Tab>
          )}
        </Tabs.List>

        <Tabs.Panel value="lab" pt="lg">
          {editable ? (
            <LabFormEditor
              contextId={editable.contextId}
              doc={template.labForm}
              template={template}
              initialValues={state.values}
              currentUser={editable.currentUser}
              canSubmit={editable.canSubmit}
              titleAside={labFormAside}
            />
          ) : (
            <Card withBorder radius="md" padding="lg" className={readable.readable}>
              {/* Read-only view of stored answers: fields are disabled but kept
                  full-contrast (same `readable` style as the lab soft-lock), and
                  we don't fabricate defaults for unfilled fields so it matches the
                  technician's editor exactly. */}
              <FormRenderer
                doc={template.labForm}
                titleAside={labFormAside}
                initialValues={state.values}
                readOnly
                fillDefaults={false}
              />
            </Card>
          )}
        </Tabs.Panel>


        {calculations.length > 0 && (
          <Tabs.Panel value="calculations" pt="lg">
            <Card withBorder radius="md" padding="lg">
              <Stack gap="md">
                <Group justify="space-between">
                  <Title order={4}>{t("calculations.title")}</Title>
                  <Text size="xs" c="dimmed">
                    {t("calculations.subtitle")}
                  </Text>
                </Group>
                <Table verticalSpacing="xs" horizontalSpacing="md">
                  <TableThead>
                    <TableTr>
                      <TableTh>{t("calculations.name")}</TableTh>
                      <TableTh>{t("calculations.formula")}</TableTh>
                      <TableTh>{t("calculations.result")}</TableTh>
                    </TableTr>
                  </TableThead>
                  <TableTbody>
                    {calculations.map(([name, calc]) => (
                      <TableTr key={name}>
                        <TableTd>
                          <Text size="sm" fw={500} ff="monospace">
                            {name}
                          </Text>
                        </TableTd>
                        <TableTd>
                          <Text size="sm" c="dimmed" ff="monospace">
                            {calc.formula}
                          </Text>
                        </TableTd>
                        <TableTd>
                          <Text size="sm" fw={500}>
                            {formatResult(calc.result)}
                          </Text>
                        </TableTd>
                      </TableTr>
                    ))}
                  </TableTbody>
                </Table>
              </Stack>
            </Card>
          </Tabs.Panel>
        )}
      </Tabs>
    </Stack>
  );
}
