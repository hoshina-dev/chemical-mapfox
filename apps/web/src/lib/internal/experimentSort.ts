export type SortField = "experiment" | "requester" | "status" | "createdAt" | "updatedAt";
export type SortDir = "asc" | "desc";
export type Sort = { field: SortField; dir: SortDir };

const SORT_FIELDS: readonly SortField[] = ["experiment", "requester", "status", "createdAt", "updatedAt"];
export const DEFAULT_SORT: Sort = { field: "updatedAt", dir: "desc" };
/** Browser storage key: the staff experiments list keeps the last sort across visits. */
export const SORT_STORAGE_KEY = "staff-experiments-sort";

/** Reads a stored sort; anything unrecognised falls back to the default. */
export function parseStoredSort(raw: string | undefined): Sort {
  if (!raw) return DEFAULT_SORT;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return DEFAULT_SORT;
    const { field, dir } = value as Record<string, unknown>;
    if (SORT_FIELDS.includes(field as SortField) && (dir === "asc" || dir === "desc")) {
      return { field: field as SortField, dir };
    }
  } catch {
    // not JSON: fall through
  }
  return DEFAULT_SORT;
}
