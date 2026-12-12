import { Alert, Container, Stack, Text, Title } from "@mantine/core";
import { getTranslations } from "next-intl/server";

import { AsyncPanel } from "@/components/async/AsyncPanel";
import { PanelSkeleton } from "@/components/async/PanelSkeleton";
import { Breadcrumbs } from "@/components/internal/Breadcrumbs";
import { ReportHeaderForm } from "@/components/internal/ReportHeaderForm";
import { requireAdmin } from "@/lib/auth/dal";
import { getSampleType, listTicketEvents, listTickets, type ReportHeader } from "@/lib/experiment-manager/client";
import { clientOf } from "@/lib/experiment/sampleForm";
import { getExperimentWorkspace } from "@/lib/internal/experiments";
import { reportHints } from "@/lib/staff/reportHints";
import {
  experimentListingPath,
  experimentReportPreviewPath,
  experimentWorkspacePath,
} from "@/lib/internal/routes";

export const dynamic = "force-dynamic";

export default function ReportPublishPage({ params }: { params: Promise<{ contextId: string }> }) {
  return (
    <Container size="xl" py="xl">
      <AsyncPanel fallback={<PanelSkeleton lines={10} />}>
        <ReportPublishContent params={params} />
      </AsyncPanel>
    </Container>
  );
}

async function ReportPublishContent({ params }: { params: Promise<{ contextId: string }> }) {
  const { contextId } = await params;
  const session = await requireAdmin();
  const t = await getTranslations("staff.reportHeader");
  const ws = await getExperimentWorkspace(contextId);
  const ticket = ws.raw;
  const crumbs = [
    { label: t("listing"), href: experimentListingPath() },
    { label: ws.experimentTitle ?? contextId, href: experimentWorkspacePath(contextId) },
    { label: t("title") },
  ];
  if (!ticket) {
    return (
      <Stack gap="lg">
        <Breadcrumbs items={crumbs} />
        <Alert color="red" variant="light">
          {ws.errors.ticket ?? t("notFound")}
        </Alert>
      </Stack>
    );
  }

  // Dropdown values only: the ticket's recorded states, the client's other order
  // numbers and the methods' lab answers. Staff pick or type what is printed.
  const [own, events, sample] = await Promise.all([
    listTickets(session.userId, { requesterUserId: ticket.requesterUserId }).catch(() => []),
    listTicketEvents(session.userId, ticket.id).catch(() => []),
    getSampleType(session.userId, ticket.sampleTypeId).catch(() => null),
  ]);
  const hints = reportHints(
    ticket,
    events,
    own.map((x) => x.marcinClientSample).filter((n) => n && n !== ticket.marcinClientSample),
    {
      requested: t("hint.requested"),
      received: t("hint.received"),
      started: (method) => t("hint.started", { method }),
      finished: (method) => t("hint.finished", { method }),
      completed: t("hint.completed"),
      published: t("hint.published"),
      today: t("hint.today"),
      thisTicket: t("hint.thisTicket"),
      otherTicket: t("hint.otherTicket"),
    },
  );
  const first = (h: { value: string }[]) => h[0]?.value ?? "";
  // Zleceniodawca: the client's answers to the sample's client form
  const client = clientOf(ticket.sampleAnswers);
  const initial: ReportHeader = {
    client,
    sampleType: ws.sampleType ?? "",
    // Opis próbki: the sample type's description
    description: sample?.description ?? "",
    orderPurpose: "",
    sampledBy: "",
    reportNumber: ticket.marcinOrder,
    orderNumber: ticket.marcinClientSample,
    receivedAt: first(hints.receivedAt),
    startedAt: first(hints.startedAt),
    finishedAt: first(hints.finishedAt),
    issuedAt: first(hints.issuedAt),
    sampleCondition: "",
    samplingMethod: "",
    samplingPlan: "",
    sampledAt: t("notGiven"),
    authorizedBy: "",
    authorizedRole: "",
  };

  return (
    <Stack gap="lg">
      <Breadcrumbs items={crumbs} />
      {/* The report's number (n/yy), printed after SPRAWOZDANIE Z BADAŃ NR. */}
      <Stack gap={4}>
        <Title order={2}>
          {ticket.marcinOrder ? `${t("title")} · ${ticket.marcinOrder}` : t("title")}
        </Title>
        <Text c="dimmed">{t("subtitle")}</Text>
      </Stack>
      <ReportHeaderForm
        contextId={contextId}
        initial={initial}
        hints={hints}
        notGiven={t("notGiven")}
        staffName={session.name}
        published={Boolean(ticket.reportPublishedAt)}
        requester={ws.requester ? (ws.requester.name ?? ws.requester.email ?? ws.requester.id) : ticket.requesterUserId}
        hasClientInfo={Boolean(client.name || client.address || client.taxId)}
        previewUrl={experimentReportPreviewPath(contextId)}
        workspaceHref={experimentWorkspacePath(contextId)}
      />
    </Stack>
  );
}
