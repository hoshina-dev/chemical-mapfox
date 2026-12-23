"use client";

import { Alert, Button, Card, Group, Modal, Stack, Text, Textarea } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { closeTicketAction } from "@/app/actions/experiment";
import { LinkButton } from "@/components/links";

/**
 * Ticket-level staff actions: open the report page (COMPLETED or CLOSED) to fill in its
 * header and publish it there. The first publish closes the ticket and releases the report
 * to the client; publishing again issues an updated version. Cancel (with a reason) an open
 * ticket.
 */
export function TicketActions({
  contextId,
  status,
  published,
  publishHref,
}: {
  contextId: string;
  status: string;
  /** Whether the report is already published (it can then be downloaded). */
  published: boolean;
  /** The report header form beside the report preview, where staff publish. */
  publishHref: string;
}) {
  const t = useTranslations("staff.lifecycle.ticket");
  const router = useRouter();
  const [cancelOpened, cancelModal] = useDisclosure(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const canPublish = status === "COMPLETED" || status === "CLOSED";
  const canCancel = !["CLOSED", "CANCELLED"].includes(status);

  function run(call: () => Promise<{ success: boolean; error?: string }>, done?: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await call();
      if (!result.success) {
        setError(result.error ?? null);
        return;
      }
      done?.();
      router.refresh();
    });
  }

  if (!canPublish && !canCancel) return null;
  return (
    <Card withBorder radius="md" padding="lg">
      <Stack gap="sm">
        <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
          {t("title")}
        </Text>
        {error && !cancelOpened && (
          <Alert color="red" variant="light" style={{ whiteSpace: "pre-line" }}>
            {error}
          </Alert>
        )}
        {/* the report first; cancelling (rare, destructive) on its own row below */}
        <Stack gap="sm" align="flex-start">
          {canPublish && (
            <LinkButton href={publishHref} variant={published ? "light" : "filled"}>
              {t(published ? "updateReport" : "reviewReport")}
            </LinkButton>
          )}
          {canCancel && (
            // white with a red label: lines up with the card's title, quieter than a red
            // fill (the modal's red button is the one that cancels)
            <Button variant="default" c="red" onClick={cancelModal.open}>
              {t("cancel")}
            </Button>
          )}
        </Stack>
      </Stack>

      <Modal opened={cancelOpened} onClose={cancelModal.close} title={t("cancelTitle")}>
        <Stack gap="md">
          <Textarea
            label={t("cancelReason")}
            value={reason}
            onChange={(e) => setReason(e.currentTarget.value)}
            autosize
            minRows={2}
            required
          />
          {error && (
            <Alert color="red" variant="light" style={{ whiteSpace: "pre-line" }}>
              {error}
            </Alert>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={cancelModal.close}>
              {t("dismiss")}
            </Button>
            <Button color="red" loading={isPending} disabled={!reason.trim()} onClick={() => run(() => closeTicketAction(contextId, reason), cancelModal.close)}>
              {t("cancelConfirm")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Card>
  );
}
