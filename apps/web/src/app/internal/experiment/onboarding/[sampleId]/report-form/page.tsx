import { Container, Stack, Text, Title } from "@mantine/core";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { AsyncPanel } from "@/components/async/AsyncPanel";
import { PanelSkeleton } from "@/components/async/PanelSkeleton";
import { ReportFormEditor } from "@/components/experiment/report/ReportFormEditor";
import { Breadcrumbs } from "@/components/internal/Breadcrumbs";
import { requireAdmin } from "@/lib/auth/dal";
import {
  onboardingPath,
  reportFormPath,
  sampleOnboardingPath,
} from "@/lib/internal/routes";
import { methodResults, storedForm } from "@/lib/report/reportTable";
import {
  getSampleType,
  listReportPdfs,
  listTemplates,
  ExperimentManagerError,
} from "@/lib/experiment-manager/client";

export const dynamic = "force-dynamic";

/** Synchronous by design; the awaits live under `AsyncPanel` (see the other onboarding pages). */
export default function ReportFormPage(
  props: Parameters<typeof ReportFormContent>[0],
) {
  return (
    <AsyncPanel
      fallback={
        <Container size="xl" py="xl">
          <PanelSkeleton lines={8} />
        </Container>
      }
    >
      <ReportFormContent {...props} />
    </AsyncPanel>
  );
}

async function ReportFormContent({
  params,
}: {
  params: Promise<{ sampleId: string }>;
}) {
  const session = await requireAdmin();
  const { sampleId } = await params;
  const t = await getTranslations("staff.reportForm");
  const tOnboarding = await getTranslations("staff.onboarding");
  let sample;
  try {
    sample = await getSampleType(session.userId, sampleId);
  } catch (error) {
    if (error instanceof ExperimentManagerError && error.status === 404)
      notFound();
    throw error;
  }
  // New sample types print on default.pdf; the editor warns when its PDF is not stored.
  const [pdfs, templates] = await Promise.all([
    listReportPdfs(session.userId),
    listTemplates(session.userId, sampleId),
  ]);
  return (
    <Container size="xl" py="xl">
      <Stack gap="lg">
        <Breadcrumbs
          items={[
            { label: tOnboarding("breadcrumb"), href: onboardingPath() },
            { label: sample.name, href: sampleOnboardingPath(sampleId) },
            { label: t("title") },
          ]}
        />
        <Stack gap={4}>
          <Title order={2}>{t("title")}</Title>
          <Text c="dimmed">{t("subtitle")}</Text>
        </Stack>
        <ReportFormEditor
          sampleId={sampleId}
          previewUrl={`${reportFormPath(sampleId)}/preview`}
          initialForm={storedForm(sample.reportForm)}
          pdfs={pdfs}
          methods={methodResults(templates)}
          sampleShown={sample.isVisibleOnWeb}
          methodsPath={sampleOnboardingPath(sampleId)}
          samplesPath={onboardingPath()}
        />
      </Stack>
    </Container>
  );
}
