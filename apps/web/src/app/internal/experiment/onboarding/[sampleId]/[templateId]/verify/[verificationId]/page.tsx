import { Alert, Container, Stack, Text, Title } from "@mantine/core";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { WorksheetVerification } from "@/components/experiment/builder/WorksheetVerification";
import { LinkAnchor } from "@/components/links";
import { requireAdmin } from "@/lib/auth/dal";
import { templateBuilderPath } from "@/lib/internal/routes";
import { loadWorksheetVerification } from "@/lib/staff/worksheetVerification";

interface PageProps {
  params: Promise<{ sampleId: string; templateId: string; verificationId: string }>;
}

export default async function WorksheetVerificationPage({ params }: PageProps) {
  const session = await requireAdmin();
  const { sampleId, templateId, verificationId } = await params;
  const t = await getTranslations("builder.worksheetVerification");
  const request = await loadWorksheetVerification(session.userId, verificationId);
  if (!request || request.check.sampleId !== sampleId || request.check.templateId !== templateId) {
    notFound();
  }
  const { check, current } = request;

  return (
    <Container size="lg" py="xl">
      <Stack gap="lg">
        <div>
          {current && <LinkAnchor href={templateBuilderPath({ sampleId, templateId })} size="sm">{current.meta.title}</LinkAnchor>}
          <Title order={1}>{t("title")}</Title>
          <Text size="sm" c="dimmed">{t("description")}</Text>
        </div>
        {current ? (
          <WorksheetVerification
            verificationId={verificationId}
            template={current.template}
            cases={check.cases}
            initialComparisons={check.report?.comparisons ?? []}
          />
        ) : (
          <Alert color="yellow">{t("stale")}</Alert>
        )}
      </Stack>
    </Container>
  );
}
