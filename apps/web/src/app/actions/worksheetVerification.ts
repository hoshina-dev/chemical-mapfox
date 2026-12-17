"use server";

import { getTranslations } from "next-intl/server";

import type { ActionResult } from "@/app/actions/onboarding";
import { requireAdmin } from "@/lib/auth/dal";
import { logHandledError } from "@/lib/log/handled";
import { recordWorksheetVerification } from "@/lib/staff/worksheetVerification";

export async function recordWorksheetVerificationAction(
  verificationId: string,
  results: unknown,
): Promise<ActionResult<null>> {
  const session = await requireAdmin();
  const t = await getTranslations("builder.worksheetVerification");
  try {
    const issue = await recordWorksheetVerification(session.userId, verificationId, results);
    return issue ? { success: false, error: t(issue) } : { success: true, data: null };
  } catch (error) {
    logHandledError(error, { action: "recordWorksheetVerificationAction" });
    return { success: false, error: t("saveFailed") };
  }
}
