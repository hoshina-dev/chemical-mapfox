import { Card, Table, TableScrollContainer, TableTbody, TableTd, TableTh, TableThead, TableTr, Text } from "@mantine/core";
import { useTranslations } from "next-intl";
import { Fragment } from "react";

import type { PublishedSection } from "@/lib/experiment/publishedResults";

/** The method's name (NA after it when not accredited) with its norm (standard) under it, as the PDF prints them. */
function MethodName({ name, norm, na }: { name: string; norm: string; na: boolean }) {
  return (
    <>
      <Text fz="sm" fw={500}>
        {name}
        {na && <sup>NA</sup>}
      </Text>
      {norm && (
        <Text fz="xs" c="dimmed">
          {norm}
        </Text>
      )}
    </>
  );
}

/**
 * The published report's results table, laid out as the PDF prints it: a method with
 * one result on its own row (name and norm | value | unit), one with several as a
 * heading row and then a row per result.
 */
export function ResultsTable({ sections }: { sections: PublishedSection[] }) {
  const t = useTranslations("experiment.detail.results");
  return (
    <Card withBorder radius="md" padding="lg">
      <Text size="xs" c="dimmed" tt="uppercase" fw={600} mb="md">
        {t("title")}
      </Text>
      <TableScrollContainer minWidth={480}>
        <Table withTableBorder verticalSpacing="sm" fz="sm">
          <TableThead>
            <TableTr>
              <TableTh>{t("method")}</TableTh>
              <TableTh ta="center">{t("result")}</TableTh>
              <TableTh ta="center">{t("unit")}</TableTh>
            </TableTr>
          </TableThead>
          <TableTbody>
            {sections.map((s, i) => {
              const [only] = s.rows;
              return s.rows.length === 1 && only ? (
                <TableTr key={i}>
                  <TableTd>
                    <MethodName name={s.name} norm={s.norm} na={s.na} />
                  </TableTd>
                  <TableTd ta="center">{only.value}</TableTd>
                  <TableTd ta="center">{only.unit}</TableTd>
                </TableTr>
              ) : (
                <Fragment key={i}>
                  <TableTr bg="gray.0">
                    <TableTd colSpan={3}>
                      <MethodName name={s.name} norm={s.norm} na={s.na} />
                    </TableTd>
                  </TableTr>
                  {s.rows.map((r, j) => (
                    <TableTr key={j}>
                      <TableTd pl="lg">{r.label}</TableTd>
                      <TableTd ta="center">{r.value}</TableTd>
                      <TableTd ta="center">{r.unit}</TableTd>
                    </TableTr>
                  ))}
                </Fragment>
              );
            })}
          </TableTbody>
        </Table>
      </TableScrollContainer>
    </Card>
  );
}
