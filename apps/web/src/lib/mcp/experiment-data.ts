import "server-only";

import { answerFieldIds, type Question } from "@repo/forms";

import { readTemplate, readValues } from "@/lib/collab/room";
import { collabRoomId } from "@/lib/experiment-manager/mappers";
import type { TicketStatus } from "@/lib/experiment-manager/client";
import { statusMeta } from "@/lib/experiment/tickets";
import {
  getExperimentWorkspace,
  type WorkspaceExperiment,
} from "@/lib/internal/experiments";

const NEXT_STEP: Record<TicketStatus, string> = {
  REQUESTED: "Waiting for the sample to be checked in.",
  RECEIVED: "Sample checked in. Staff can start its pending methods.",
  IN_PROGRESS:
    "Staff can record measurements and finish each method in the browser.",
  COMPLETED:
    "Every method is finished. In the browser, open Review report, fill in Authorized by and Role, and publish to close the ticket.",
  CLOSED: "Closed. Use get_report_download_url to download the published report, or Update report in the browser to issue an update.",
  CANCELLED: "Cancelled.",
};

function pickAnswers<T>(questions: Question[], values: Record<string, T>) {
  const ids = answerFieldIds(questions);
  return Object.fromEntries(
    Object.entries(values).filter(([id]) => ids.has(id)),
  );
}

async function readMethod(contextId: string, experiment: WorkspaceExperiment) {
  const { id, name, status, state } = experiment;
  const room = collabRoomId(contextId, id);
  const labValues =
    status === "IN_PROGRESS" && (await readTemplate(room))
      ? await readValues(room)
      : state.values;
  return {
    id,
    method: name,
    templateId: state.templateId,
    status,
    startedAt: experiment.startedAt,
    finishedAt: experiment.finishedAt,
    clientIntake: {
      ...state.template.clientForm,
      answers: pickAnswers(state.template.clientForm.questions, state.values),
    },
    labForm: {
      ...state.template.labForm,
      values: pickAnswers(state.template.labForm.questions, labValues),
    },
    calculations: state.wireSnapshot.calculations,
  };
}

export async function readExperimentData(
  contextId: string,
  experimentId?: string,
  includeAll = false,
) {
  const ws = await getExperimentWorkspace(contextId, experimentId);
  if (!ws.ticket) {
    return {
      ok: false,
      status: ws.errors.ticket ? 502 : 404,
      error: ws.errors.ticket ?? `No ticket found with id ${contextId}.`,
    } as const;
  }
  if (experimentId && ws.selected?.id !== experimentId) {
    return {
      ok: false,
      status: 404,
      error: `Experiment ${experimentId} is not on ticket ${contextId}.`,
    } as const;
  }

  const status = ws.ticket.status as TicketStatus;
  const methods = ws.experiments.map((e) => ({
    id: e.id,
    method: e.name,
    templateId: e.state.templateId,
    status: e.status,
  }));
  const sampleForm = ws.raw?.sampleForm;
  const data = {
    contextId,
    title: ws.experimentTitle,
    sampleType: ws.sampleType,
    status,
    statusLabel: statusMeta(status).label,
    nextStep: NEXT_STEP[status],
    requester: ws.requester
      ? { name: ws.requester.name, email: ws.requester.email }
      : null,
    sampleIntake: sampleForm
      ? { ...sampleForm, answers: pickAnswers(sampleForm.questions, ws.raw?.sampleAnswers ?? {}) }
      : null,
    ticketNumbers: {
      reportNumber: ws.raw?.marcinOrder || null,
      orderNumber: ws.raw?.marcinClientSample || null,
    },
    timeline: {
      createdAt: ws.ticket.createdAt,
      sampleReceivedAt: ws.ticket.sampleReceivedAt,
      experimentStartedAt: ws.ticket.experimentStartedAt,
      resultsSubmittedAt: ws.ticket.resultsSubmittedAt,
      closedAt: ws.ticket.closedAt,
    },
    reportPublishedAt: ws.raw?.reportPublishedAt ?? null,
    warnings: Object.values(ws.errors).length > 0 ? ws.errors : undefined,
  };

  if (includeAll) {
    const selected = experimentId
      ? ws.experiments.filter((e) => e.id === experimentId)
      : ws.experiments;
    return {
      ok: true,
      data: {
        ...data,
        experiments: await Promise.all(
          selected.map((e) => readMethod(contextId, e)),
        ),
      },
    } as const;
  }

  return {
    ok: true,
    data: {
      ...data,
      experiments: methods,
      experiment: ws.selected
        ? await readMethod(contextId, ws.selected)
        : undefined,
    },
  } as const;
}

export function experimentDataFilename(
  contextId: string,
  experimentId?: string,
): string {
  const parts = experimentId ? [contextId, experimentId] : [contextId];
  return `experiment-${parts.map((id) => id.replace(/[^a-zA-Z0-9_-]/g, "")).join("-")}.json`;
}
