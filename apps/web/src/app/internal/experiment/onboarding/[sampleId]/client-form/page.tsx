import { Container, Group, Stack, Title } from "@mantine/core";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { AsyncPanel } from "@/components/async/AsyncPanel";
import { PanelSkeleton } from "@/components/async/PanelSkeleton";
import { SampleClientFormEditor } from "@/components/experiment/builder/SampleClientFormEditor";
import { LinkButton } from "@/components/links";
import { requireAdmin } from "@/lib/auth/dal";
import { getSampleType, ExperimentManagerError } from "@/lib/experiment-manager/client";
import { isFixedSampleQuestion } from "@/lib/experiment/sampleForm";
import { sampleOnboardingPath } from "@/lib/internal/routes";

export const dynamic = "force-dynamic";

/** Synchronous by design; the awaits live under `AsyncPanel` (see the other onboarding pages). */
export default function SampleClientFormPage(props: Parameters<typeof SampleClientFormContent>[0]) {
  return (
    <AsyncPanel
      fallback={
        <Container size="xl" py="xl">
          <PanelSkeleton lines={8} />
        </Container>
      }
    >
      <SampleClientFormContent {...props} />
    </AsyncPanel>
  );
}

async function SampleClientFormContent({ params }: { params: Promise<{ sampleId: string }> }) {
  const session = await requireAdmin();
  const { sampleId } = await params;
  const t = await getTranslations("staff.sampleClientForm");
  let sample;
  try {
    sample = await getSampleType(session.userId, sampleId);
  } catch (error) {
    if (error instanceof ExperimentManagerError && error.status === 404) notFound();
    throw error;
  }
  const { questions, ...doc } = sample.clientForm;
  return (
    <Container size="xl" py="xl">
      <Stack gap="md">
        {/* The method builder's header: title, back on the right */}
        <Stack gap={4}>
          <Group justify="space-between">
            <Title order={2}>
              {sample.name}: {t("title")}
            </Title>
            <LinkButton variant="subtle" href={sampleOnboardingPath(sampleId)}>
              {t("back")}
            </LinkButton>
          </Group>
        </Stack>
        <SampleClientFormEditor
          sampleId={sampleId}
          fixed={questions.filter((q) => isFixedSampleQuestion(q.id))}
          initial={{ ...doc, questions: questions.filter((q) => !isFixedSampleQuestion(q.id)) }}
        />
      </Stack>
    </Container>
  );
}
