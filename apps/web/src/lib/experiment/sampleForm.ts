/**
 * The questions every sample's client form starts with: the client (Zleceniodawca) the
 * report header prints. experiment-manager adds them; staff cannot change or remove them.
 */
export const SAMPLE_FIXED_QUESTIONS = [
  "client_name",
  "client_street",
  "client_house_number",
  "client_postal_code",
  "client_city",
  "client_tax_id",
] as const;

/** The Zleceniodawca block from the client's answers: name, address lines, NIP. */
export function clientOf(answers: Record<string, unknown> | null | undefined) {
  const text = (id: string) => {
    const v = answers?.[id];
    return typeof v === "string" ? v.trim() : "";
  };
  const line = (a: string, b: string) =>
    [text(a), text(b)].filter(Boolean).join(" ");
  return {
    name: text("client_name"),
    address: [
      line("client_street", "client_house_number"),
      line("client_postal_code", "client_city"),
    ]
      .filter(Boolean)
      .join("\n"),
    taxId: text("client_tax_id"),
  };
}

export const isFixedSampleQuestion = (id: string) =>
  (SAMPLE_FIXED_QUESTIONS as readonly string[]).includes(id);

/**
 * The starting answers for a new request's client block, from the user's last request
 * (`details`, as experiment-manager returns it): only fixed client questions this form
 * asks (`askedIds`), never a sample's own, and no blank ones. The client can change them.
 */
export function clientPrefill(
  askedIds: readonly string[],
  details: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(
    askedIds
      .filter(isFixedSampleQuestion)
      .flatMap((id) => {
        const v = details[id]?.trim();
        return v ? [[id, v]] : [];
      }),
  );
}
