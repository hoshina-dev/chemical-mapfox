// custapi stores `metadata` verbatim and other apps share it, so read only our
// keys and check their types. On PATCH it merges by top-level key; a null
// value deletes the key.
export const ORGANIZATION_KEY = "organization";
export const ORGANIZATION_MAX_LENGTH = 255;

export function readUserOrganization(metadata: object | undefined) {
  const value = (metadata as Record<string, unknown> | undefined)?.[
    ORGANIZATION_KEY
  ];
  return typeof value === "string" ? value : undefined;
}
