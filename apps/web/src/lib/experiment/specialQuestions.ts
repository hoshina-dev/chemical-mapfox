import type { FormDoc, Question } from "@repo/forms";

// Special question ids: questions whose answers the report prints (experiment-manager's
// special_questions.go). The global client questions (client_*) are in sampleForm.ts;
// these are the ones staff add to a method's client form.

/**
 * A method's special calculation: true/false, whether its result is within the
 * accredited range. false prints NA after the method's name on the report.
 */
export const ACCREDITED_CALCULATION = "accredited";

export const isAccreditedCalculation = (name: string | null | undefined) =>
  name?.trim() === ACCREDITED_CALCULATION;

/** The standard the client asks a method to be tested by. */
export const STANDARD_QUESTION_ID = "standard";

/**
 * The special `standard` question: id `standard`, a text dropdown, in a method's client
 * form. Any other question with that id is an ordinary one the report ignores.
 */
export function isStandardQuestion(q: Pick<Question, "id" | "type">): boolean {
  return q.id === STANDARD_QUESTION_ID && q.type === "select-string";
}

function standardQuestion(clientForm: FormDoc | null | undefined) {
  return clientForm?.questions.find(isStandardQuestion);
}

/**
 * The standard an experiment is tested by: the client's answer, else its client form's
 * default; "" when the method asks no standard (the report then prints none).
 */
export function experimentStandard(context: {
  clientForm?: FormDoc | null;
  values?: Record<string, unknown> | null;
}): string {
  const q = standardQuestion(context.clientForm);
  if (!q) return "";
  const answer = context.values?.[STANDARD_QUESTION_ID];
  if (typeof answer === "string" && answer.trim()) return answer.trim();
  const fallback = q.type === "select-string" ? q.config.default : undefined;
  return typeof fallback === "string" ? fallback.trim() : "";
}
