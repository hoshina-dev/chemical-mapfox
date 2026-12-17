import { describe, expect, it } from "vitest";

import {
  catalogueLevel,
  consentedScope,
  formatScope,
  grantedScopes,
  parseRequestedScope,
  SCOPES,
} from "./scopes";

describe("parseRequestedScope", () => {
  it("offers each choice when a client omits scope or requests the legacy staff scope", () => {
    expect(parseRequestedScope(undefined)).toEqual(SCOPES);
    expect(parseRequestedScope("  ")).toEqual(SCOPES);
    expect(parseRequestedScope("staff")).toEqual(SCOPES);
  });

  it("offers narrower catalogue choices within the requested level", () => {
    expect(parseRequestedScope("templates:manage templates:manage")).toEqual([
      "catalogue:read", "templates:create", "templates:manage",
    ]);
    expect(parseRequestedScope("templates:create")).toEqual(["catalogue:read", "templates:create"]);
  });

  it("rejects unknown scopes even when staff was also requested", () => {
    expect(parseRequestedScope("experiments:read admin")).toBeNull();
    expect(parseRequestedScope("staff admin")).toBeNull();
  });
});

describe("consentedScope", () => {
  const requested = formatScope(SCOPES);

  it("defaults to catalogue view and keeps catalogue levels mutually exclusive", () => {
    expect(consentedScope(requested, [], [])).toBe("catalogue:read");
    expect(consentedScope(requested, ["catalogue:read"], [])).toBe("catalogue:read");
    expect(consentedScope(requested, ["templates:manage", "templates:create"], [])).toBe("catalogue:read");
    expect(consentedScope(requested, ["templates:manage"], ["catalogue:visibility"]))
      .toBe("catalogue:read templates:manage catalogue:visibility");
  });

  it("grants only offered permissions and keeps recording and cancellation separate", () => {
    expect(consentedScope("catalogue:read templates:create", ["templates:manage"], ["experiments:read"]))
      .toBe("catalogue:read");
    expect(consentedScope(requested, ["templates:create"], ["experiments:record"]))
      .toBe("catalogue:read templates:create experiments:record");
    expect(consentedScope(requested, ["catalogue:read"], ["experiments:cancel"]))
      .toBe("catalogue:read experiments:cancel");
  });
});

describe("grantedScopes", () => {
  it("preserves old grants and uses catalogue-only for blank or invalid stored scopes", () => {
    expect([...grantedScopes("staff")]).toEqual(SCOPES.filter((scope) => scope !== "templates:create"));
    expect([...grantedScopes("experiments:read templates:create")]).toEqual([
      "catalogue:read", "templates:create", "experiments:read",
    ]);
    expect([...grantedScopes("experiments:read experiments:write templates:write")]).toEqual([
      "catalogue:read", "templates:manage", "experiments:read", "experiments:record",
      "experiments:cancel", "catalogue:visibility",
    ]);
    expect([...grantedScopes("bogus")]).toEqual(["catalogue:read"]);
    expect([...grantedScopes("")]).toEqual(["catalogue:read"]);
  });

  it("reports one effective catalogue level", () => {
    expect(catalogueLevel(grantedScopes("staff"))).toBe("templates:manage");
    expect(catalogueLevel(grantedScopes("catalogue:read templates:create"))).toBe("templates:create");
    expect(catalogueLevel(grantedScopes("experiments:read"))).toBe("catalogue:read");
  });
});
