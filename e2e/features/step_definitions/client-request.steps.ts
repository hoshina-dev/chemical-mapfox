import assert from "node:assert/strict";

import { Given, Then, When } from "@cucumber/cucumber";
import { clickUntil, waitForHydration } from "../support/interactions.js";
import {
  findTicket,
  experimentManager,
  seedSampleType,
  seedTemplate,
} from "../support/stub/modules/experiment-manager.js";
import type { ChemFoxWorld } from "../support/world.js";

// --- data setup ----------------------------------------------------------

Given(
  "the catalog offers a sample {string} with experiment {string}",
  function (this: ChemFoxWorld, sampleName: string, templateTitle: string) {
    seedSampleType(sampleName, {
      description: `${sampleName} specimens accepted by the lab.`,
    });
    seedTemplate(sampleName, templateTitle, {
      description: `${templateTitle} run on a ${sampleName} specimen.`,
      body: {
        clientForm: {
          name: "Client intake",
          questions: [
            { id: "sample_summary", type: "string", label: "Sample description", required: true },
          ],
        },
      },
    });
  },
);

// --- catalogue browsing --------------------------------------------------

Then(
  "I should see the specimen {string}",
  async function (this: ChemFoxWorld, sampleName: string) {
    await this.page
      .getByText(sampleName, { exact: false })
      .first()
      .waitFor({ state: "visible", timeout: 15_000 });
  },
);

When(
  "I expand the {string} specimen",
  async function (this: ChemFoxWorld, sampleName: string) {
    const control = this.page
      .getByRole("button")
      .filter({ hasText: sampleName })
      .first();
    // The header toggles. Clicks made before hydration can be replayed by React
    // afterwards and close the panel again, so wait for hydration and only click
    // while it is closed.
    await waitForHydration(control);
    const open = async () => (await control.getAttribute("aria-expanded")) === "true";
    if (!(await open())) await clickUntil(this, control, open);
    await this.page
      .getByText("Tick the methods to run on your sample.")
      .first()
      .waitFor({ state: "visible", timeout: 15_000 });
  },
);

Then(
  "I should see the experiment {string} in the catalogue",
  async function (this: ChemFoxWorld, templateTitle: string) {
    await this.page
      .getByText(templateTitle, { exact: false })
      .first()
      .waitFor({ state: "visible", timeout: 15_000 });
  },
);

// --- intake flow ---------------------------------------------------------

When(
  "I request the experiment {string}",
  async function (this: ChemFoxWorld, templateTitle: string) {
    await this.page.getByRole("checkbox", { name: templateTitle }).first().check();
    await this.page.getByRole("link", { name: "Request 1", exact: true }).click();
  },
);

Then(
  "I should be on the request form for {string}",
  async function (this: ChemFoxWorld, templateTitle: string) {
    await this.page.waitForURL(
      (url) =>
        /^\/experiment\/request\/(?!listing(?:\/|$))[^/]+$/.test(
          new URL(url).pathname,
        ),
      { timeout: 30_000 },
    );
    await this.page
      .getByText(templateTitle, { exact: true })
      .first()
      .waitFor({ state: "visible", timeout: 15_000 });
  },
);

When(
  "I fill in the {string} field with {string}",
  async function (this: ChemFoxWorld, label: string, value: string) {
    const field = this.page.getByLabel(label).first();
    await field.waitFor({ state: "visible", timeout: 15_000 });
    await field.fill(value);
  },
);

// The client form every sample asks first: who the client is (Zleceniodawca).
When("I fill in my details as the client", async function (this: ChemFoxWorld) {
  const details: [string, string][] = [
    ["Zleceniodawca (firma lub imię i nazwisko)", "Węglo-Smyk Sp. z o.o."],
    ["Ulica", "ul. Dworcowa"],
    ["Numer domu / lokalu", "64"],
    ["Kod pocztowy", "41-404"],
    ["Miejscowość", "Mysłowice"],
  ];
  for (const [label, value] of details) {
    const field = this.page.getByLabel(label).first();
    await field.waitFor({ state: "visible", timeout: 15_000 });
    await field.fill(value);
  }
});

When("I submit the request", async function (this: ChemFoxWorld) {
  await this.page
    .getByRole("button", { name: "Submit request" })
    .first()
    .click();
});

Then(
  "I should land on my experiment workspace",
  async function (this: ChemFoxWorld) {
    await this.page.waitForURL(
      (url) => /^\/experiment\/listing\/[^/]+$/.test(new URL(url).pathname),
      { timeout: 30_000 },
    );
    assert.match(this.currentPath(), /^\/experiment\/listing\/[^/]+$/);
  },
);

Then(
  "the lab receives my request for {string} with {string}",
  function (this: ChemFoxWorld, templateTitle: string, answer: string) {
    const id = this.currentPath().split("/").at(-1) ?? "";
    const ticket = findTicket(id);
    assert.ok(ticket, `experiment-manager has no ticket ${id} (${experimentManager.tickets.length} tickets)`);
    assert.equal(ticket.experiments.length, 1);
    assert.equal(ticket.experiments[0].templateName, templateTitle);
    assert.deepEqual(ticket.experiments[0].context.values, { sample_summary: answer });
  },
);
