import { expect, it } from "vitest";

import { readUserOrganization } from "./userMetadata";

it("reads the organization string", () => {
  expect(readUserOrganization({ organization: "Hoshina Labs" })).toBe("Hoshina Labs");
});

it("ignores a missing or non-string organization", () => {
  expect(readUserOrganization(undefined)).toBeUndefined();
  expect(readUserOrganization({})).toBeUndefined();
  expect(readUserOrganization({ organization: 42 })).toBeUndefined();
});
