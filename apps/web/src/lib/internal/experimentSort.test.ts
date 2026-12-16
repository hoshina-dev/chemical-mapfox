import { describe, expect, it } from "vitest";

import { parseStoredSort } from "@/lib/internal/experimentSort";

describe("parseStoredSort", () => {
  it("keeps a valid stored sort", () => {
    expect(parseStoredSort(JSON.stringify({ field: "createdAt", dir: "asc" }))).toEqual({
      field: "createdAt",
      dir: "asc",
    });
  });

  it.each([undefined, "", "not json", "null", "[]", '{"field":"nope","dir":"asc"}', '{"field":"createdAt","dir":"up"}'])(
    "falls back to newest-updated-first for %j",
    (raw) => {
      expect(parseStoredSort(raw)).toEqual({ field: "updatedAt", dir: "desc" });
    },
  );
});
