import { describe, expect, it } from "vitest";

import { clientPrefill } from "./sampleForm";

describe("clientPrefill", () => {
  const asked = [
    "client_name",
    "client_street",
    "client_house_number",
    "client_postal_code",
    "client_city",
    "client_tax_id",
    "grain",
  ];

  it("fills the fixed client questions the form asks, as written last time", () => {
    expect(
      clientPrefill(asked, {
        client_name: "Węglo-Smyk Sp. z o.o.",
        client_city: "Mysłowice",
        client_tax_id: "123-456-32-18",
      }),
    ).toEqual({
      client_name: "Węglo-Smyk Sp. z o.o.",
      client_city: "Mysłowice",
      client_tax_id: "123-456-32-18",
    });
  });

  it("never fills a sample's own question, or one this form does not ask", () => {
    expect(
      clientPrefill(["client_name"], {
        client_name: "A",
        client_city: "Kraków",
        grain: "0-20 mm",
      }),
    ).toEqual({ client_name: "A" });
  });

  it("leaves blank answers out", () => {
    expect(clientPrefill(asked, { client_name: "  " })).toEqual({});
    expect(clientPrefill(asked, {})).toEqual({});
  });
});
