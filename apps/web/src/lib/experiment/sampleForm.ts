/**
 * The questions every sample's client form starts with (experiment-manager adds them;
 * the report header prints their answers). Staff cannot change or remove them.
 */
export const SAMPLE_FIXED_QUESTIONS = ["sample_description", "order_purpose", "sampled_by"] as const;

export const isFixedSampleQuestion = (id: string) =>
  (SAMPLE_FIXED_QUESTIONS as readonly string[]).includes(id);
