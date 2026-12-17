import "server-only";

import { randomUUID } from "node:crypto";

import { answerFieldIds } from "@repo/forms";

import type { ActionResult } from "@/app/actions/onboarding";
import { ExperimentManagerError, getTemplate, getTemplateRevision } from "@/lib/experiment-manager/client";
import { templateToLoaded } from "@/lib/experiment-manager/mappers";
import { finalCalcName } from "@/lib/forms/dishFormula";
import {
  compareWorksheetCase,
  worksheetCasesSchema,
  worksheetResultsSchema,
  type WorksheetCase,
  type WorksheetComparison,
} from "@/lib/forms/worksheetVerification";
import { templateWorksheetPath } from "@/lib/internal/routes";
import { logHandledError } from "@/lib/log/handled";
import { getRedis } from "@/lib/redis/client";

const TTL_MS = 60 * 60 * 1000;
const MAX_BYTES = 100_000;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const key = (id: string) => `worksheet-check:${id}`;

interface WorksheetVerification {
  verificationId: string;
  templateId: string;
  sampleId: string;
  owner: string;
  revision: string;
  expiresAt: number;
  cases: WorksheetCase[];
  report?: { checkedAt: string; comparisons: WorksheetComparison[] };
}

export interface WorksheetVerificationStatus {
  verificationId: string;
  templateId: string;
  revision: string;
  status: "pending" | "verified" | "mismatch" | "stale";
  checkedAt?: string;
  source?: "signed-in browser";
  comparisons?: WorksheetComparison[];
}

export async function prepareWorksheetVerification(
  actor: string,
  templateId: string,
  cases: WorksheetCase[],
): Promise<ActionResult<WorksheetVerificationStatus & { path: string }>> {
  if (!worksheetCasesSchema.safeParse(cases).success || Buffer.byteLength(JSON.stringify(cases)) > MAX_BYTES) {
    return { success: false, error: "Provide 1–20 worksheet examples within 100 KB." };
  }
  if (new Set(cases.map(({ name }) => name)).size !== cases.length) {
    return { success: false, error: "Give each worksheet example a distinct name." };
  }
  try {
    const raw = await getTemplate(actor, templateId);
    const { template, valid } = templateToLoaded(raw);
    const dishRun = template.labForm.dishRun;
    if (!valid || !dishRun?.rules.length || !dishRun.finals?.length) {
      return { success: false, error: "Worksheet verification requires a valid dish run with at least one tolerance rule and a final result." };
    }
    const targets = new Set(dishRun.rules.map(({ target }) => target));
    const finalNames = new Set(dishRun.finals.map(finalCalcName));
    const fields = answerFieldIds([...template.clientForm.questions, ...template.labForm.questions]);
    for (const { name, values, expected } of cases) {
      const unknown = Object.keys(values).filter((field) => !fields.has(field));
      if (unknown.length) {
        return { success: false, error: `Example '${name}' has unknown question IDs: ${unknown.join(", ")}.` };
      }
      if (Object.keys(expected.readings).length !== targets.size ||
          [...targets].some((target) => !Object.hasOwn(expected.readings, target) ||
            expected.readings[target]!.length < 2 || expected.readings[target]!.length > dishRun.maxDishes)) {
        return { success: false, error: `Example '${name}' needs 2–${dishRun.maxDishes} expected readings for each of: ${[...targets].join(", ")}.` };
      }
      if (Object.keys(expected.finals).length !== finalNames.size ||
          [...finalNames].some((name) => !Object.hasOwn(expected.finals, name) ||
            (expected.finals[name] === null) !== (expected.decision === "repeat"))) {
        return { success: false, error: `Example '${name}' must specify each final (${[...finalNames].join(", ")}). Use numbers for accept and null for repeat.` };
      }
    }
    const verificationId = randomUUID();
    const revision = getTemplateRevision(raw);
    const ref = { sampleId: raw.sampleTypeId, templateId: raw.id };
    const expiresAt = Date.now() + TTL_MS;
    const check: WorksheetVerification = { ...ref, verificationId, revision, owner: actor, cases, expiresAt };
    await getRedis().set(key(verificationId), JSON.stringify(check), "PXAT", expiresAt);
    const path = templateWorksheetPath(ref, verificationId);
    return { success: true, data: { verificationId, templateId: raw.id, revision, status: "pending", path } };
  } catch (error) {
    logHandledError(error, { op: "worksheetVerification.prepare" });
    return { success: false, error: "Could not prepare worksheet verification." };
  }
}

export async function loadWorksheetVerification(actor: string, verificationId: string) {
  if (!UUID.test(verificationId)) return null;
  const stored = await getRedis().get(key(verificationId));
  if (!stored) return null;
  const check = JSON.parse(stored) as WorksheetVerification;
  if (check.owner !== actor) return null;
  const raw = await getTemplate(actor, check.templateId).catch((error: unknown) => {
    if (error instanceof ExperimentManagerError && error.status === 404) return null;
    throw error;
  });
  const current = raw && getTemplateRevision(raw) === check.revision ? templateToLoaded(raw) : null;
  return { check, current };
}

export async function readWorksheetVerification(
  actor: string,
  verificationId: string,
): Promise<ActionResult<WorksheetVerificationStatus>> {
  try {
    const request = await loadWorksheetVerification(actor, verificationId);
    if (!request) return { success: false, error: "Worksheet verification was not found or has expired." };
    const { check, current } = request;
    const base = { verificationId, templateId: check.templateId, revision: check.revision };
    if (!current) return { success: true, data: { ...base, status: "stale" } };
    if (!check.report) return { success: true, data: { ...base, status: "pending" } };
    const status = check.report.comparisons.every(({ matches }) => matches) ? "verified" : "mismatch";
    return { success: true, data: { ...base, ...check.report, status, source: "signed-in browser" } };
  } catch (error) {
    logHandledError(error, { op: "worksheetVerification.read" });
    return { success: false, error: "Could not load worksheet verification." };
  }
}

export async function recordWorksheetVerification(actor: string, verificationId: string, actual: unknown) {
  const request = await loadWorksheetVerification(actor, verificationId);
  if (!request) return "expired";
  if (!request.current) return "stale";
  const { check } = request;
  const parsed = worksheetResultsSchema.safeParse(actual);
  if (!parsed.success || parsed.data.length !== check.cases.length ||
      Buffer.byteLength(JSON.stringify(parsed.data)) > MAX_BYTES) return "saveFailed";
  check.report = {
    checkedAt: new Date().toISOString(),
    comparisons: check.cases.map((example, index) => compareWorksheetCase(example, parsed.data[index]!)),
  };
  // A browser run may finish after expiry. Keep its original expiry and never recreate it.
  const stored = await getRedis().set(key(verificationId), JSON.stringify(check), "PXAT", check.expiresAt, "XX");
  return stored === "OK" ? null : "expired";
}
