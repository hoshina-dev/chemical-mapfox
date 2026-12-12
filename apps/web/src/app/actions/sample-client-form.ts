"use server";

import { FormDoc } from "@repo/forms";
import { getTranslations } from "next-intl/server";

import type { ActionResult } from "@/app/actions/onboarding";
import { requireAdmin } from "@/lib/auth/dal";
import { experimentManagerMessage, putSampleClientForm } from "@/lib/experiment-manager/client";
import { isFixedSampleQuestion } from "@/lib/experiment/sampleForm";
import { logHandledError } from "@/lib/log/handled";

/**
 * Save the sample's own client questions (the fixed ones are experiment-manager's and are
 * not sent). Tickets already requested keep the form they were asked.
 */
export async function saveSampleClientFormAction(
  sampleId: string,
  form: FormDoc,
): Promise<ActionResult<null>> {
  const session = await requireAdmin();
  const t = await getTranslations("staff.sampleClientForm");
  const parsed = FormDoc.safeParse(form);
  if (!parsed.success) return { success: false, error: t("invalid") };
  const own = { ...parsed.data, questions: parsed.data.questions.filter((q) => !isFixedSampleQuestion(q.id)) };
  try {
    await putSampleClientForm(session.userId, sampleId, own);
    return { success: true, data: null };
  } catch (error) {
    logHandledError(error, { action: "saveSampleClientFormAction", sampleId });
    return { success: false, error: experimentManagerMessage(error, t("saveError")) };
  }
}
