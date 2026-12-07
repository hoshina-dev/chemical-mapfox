"use server";

import { getTranslations } from "next-intl/server";

import type { ActionResult } from "@/app/actions/onboarding";
import { requireAdmin } from "@/lib/auth/dal";
import { logHandledError } from "@/lib/log/handled";
import {
  putReportForm,
  type ReportForm,
  experimentManagerMessage,
} from "@/lib/experiment-manager/client";

// experiment-manager checks the table (each row a printable result of the section's
// method, labels on sections with several rows) and the PDF's name.

/** Save the results table and its blank form (the editor's autosave). */
export async function saveReportTableAction(
  sampleId: string,
  form: ReportForm,
): Promise<ActionResult<null>> {
  const session = await requireAdmin();
  try {
    await putReportForm(session.userId, sampleId, form);
    return { success: true, data: null };
  } catch (error) {
    logHandledError(error, { action: "saveReportTableAction", sampleId });
    const t = await getTranslations("staff.reportForm");
    return {
      success: false,
      error: experimentManagerMessage(error, t("saveError")),
    };
  }
}
