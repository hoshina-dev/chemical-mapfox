import { Stack, Text, Title } from "@mantine/core";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { ACCREDITED_EXAMPLES } from "@/lib/experiment/specialQuestions";

import { AccreditedCalculationExample } from "./AccreditedCalculationExample";
import { StandardQuestionExample } from "./StandardQuestionExample";
import { StandardsCardExample } from "./StandardsCardExample";

// The messages keep the guide shape (sections.{key}.heading/body): the AI assistant reads them as text.

/** One special id: the id as its heading, then its paragraphs, each followed by its example. */
function SpecialId({
  heading,
  body,
  examples,
}: {
  heading: string;
  body: string;
  examples: ReactNode[];
}) {
  return (
    <Stack gap="sm" component="section">
      <Title order={4} fs="italic">
        {heading}
      </Title>
      {body.split(/\n\n+/).map((paragraph, i) => (
        <Stack key={paragraph.slice(0, 48)} gap="sm">
          <Text>{paragraph}</Text>
          {/* Examples are for showing, not trying: no clicking, focusing or typing in them. */}
          {examples[i] && <div inert>{examples[i]}</div>}
        </Stack>
      ))}
    </Stack>
  );
}

export default async function StaffDocsSpecialIdsPage() {
  const t = await getTranslations("docs.staff.specialIds");
  return (
    <Stack gap="xl" maw={720}>
      <Stack gap="sm">
        <Title order={2}>{t("title")}</Title>
        <Text c="dimmed" size="lg">
          {t("subtitle")}
        </Text>
      </Stack>

      <Stack gap="lg" component="section">
        <Stack gap="sm">
          <Title order={3}>{t("sections.what.heading")}</Title>
          <Text>{t("sections.what.body")}</Text>
        </Stack>
        <SpecialId
          heading={t("sections.standard.heading")}
          body={t("sections.standard.body")}
          examples={[
            <StandardQuestionExample key="question" />,
            <StandardsCardExample key="card" />,
          ]}
        />
        <SpecialId
          heading={t("sections.accredited.heading")}
          body={t("sections.accredited.body")}
          examples={ACCREDITED_EXAMPLES.map((formula) => (
            <AccreditedCalculationExample key={formula} formula={formula} />
          ))}
        />
      </Stack>
    </Stack>
  );
}
