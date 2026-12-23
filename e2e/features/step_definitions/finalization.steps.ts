import assert from "node:assert/strict";

import { Given, Then, When } from "@cucumber/cucumber";

import { clickUntil, waitForHydration } from "../support/interactions.js";
import { runtime } from "../support/runtime.js";
import { findTemplate, findTicket, seedSampleType } from "../support/stub/modules/experiment-manager.js";
import { seedTicketFor } from "../support/tickets.js";
import type { ChemFoxWorld } from "../support/world.js";

// --- data setup ----------------------------------------------------------

Given(
  "an in-progress purity experiment {string} requested by {string}",
  function (this: ChemFoxWorld, contextId: string, email: string) {
    seedTicketFor(email, {
      id: contextId,
      name: "Coal proximate analysis",
      stage: "IN_PROGRESS",
      methods: [
        {
          name: "Purity",
          body: {
            labForm: {
              name: "Purity",
              questions: [
                { id: "mass_pure", type: "number", label: "Pure mass (g)" },
                { id: "mass_total", type: "number", label: "Total mass (g)" },
              ],
            },
            // Evaluated for real by the browser's Pyodide engine.
            calculations: {
              purity: { formula: "round(values['mass_pure'] / values['mass_total'] * 100)" },
            },
          },
          values: { mass_pure: 9, mass_total: 10 },
        },
      ],
    });
  },
);

Given(
  "the {string} report prints {string} of {string} in {string}",
  function (sample: string, result: string, method: string, unit: string) {
    const st = seedSampleType(sample);
    const tpl = findTemplate(method);
    assert.ok(tpl && tpl.sampleTypeId === st.id, `no method "${method}" on "${sample}"`);
    st.reportForm = { sections: [{ template: tpl.id, rows: [{ result, unit }] }] };
  },
);

Given(
  "the client chose the standard {string} for {string} on {string}",
  function (standard: string, method: string, contextId: string) {
    const e = findTicket(contextId)?.experiments.find((x) => x.templateName === method);
    assert.ok(e, `no method "${method}" on "${contextId}"`);
    e.context.clientForm = {
      name: "Client form",
      questions: [{
        id: "standard", type: "select-string", label: "Norma badania", required: true,
        config: { options: [{ label: "PN-TEST 0:2020", value: "PN-TEST 0:2020" }, { label: standard, value: standard }], default: "PN-TEST 0:2020" },
      }],
    };
    e.context.values = { ...(e.context.values as Record<string, unknown>), standard };
  },
);

// --- navigation ----------------------------------------------------------

When(
  "I open the workspace for {string}",
  async function (this: ChemFoxWorld, contextId: string) {
    await this.goto(`/internal/experiment/${contextId}`);
    await this.page
      .getByRole("heading", { name: "Coal proximate analysis" })
      .waitFor({ state: "visible", timeout: 30_000 });
  },
);

When("I try to publish the report", async function (this: ChemFoxWorld) {
  // The workspace links to the report page (header + preview), which publishes.
  await this.page.getByRole("link", { name: "Review report", exact: true }).click();
  // One click: each click clears the previous error before the action runs.
  const publish = this.page.getByRole("button", { name: "Publish report and close", exact: true });
  await waitForHydration(publish);
  // Publish stays disabled until someone authorizes the report.
  await this.page.getByRole("combobox", { name: "Authorized by" }).fill("Jan Kowalski");
  await this.page.getByRole("combobox", { name: "Role" }).fill("Kierownik Laboratorium");
  this.page.on("dialog", (dialog) => {
    dialog.accept().catch(() => {});
  }); // publishing asks to confirm (it emails the requester)
  await publish.click();
  await this.page
    .getByText("Could not publish the report.")
    .first()
    .waitFor({ state: "visible", timeout: 15_000 });
});

// --- assertions ----------------------------------------------------------

Then(
  "the calculations should show a result of {string}",
  async function (this: ChemFoxWorld, value: string) {
    const cell = this.page.getByRole("cell", { name: value, exact: true });
    await clickUntil(
      this,
      this.page.getByRole("tab", { name: /Calculations/ }),
      () => cell.isVisible(),
    );
  },
);

Then(
  "experiment-manager stored the result {string} for {string} on {string}",
  function (this: ChemFoxWorld, value: string, key: string, contextId: string) {
    const calcs = findTicket(contextId)?.experiments[0].context.calculations as
      | Record<string, { result: unknown }>
      | undefined;
    assert.equal(JSON.stringify(calcs?.[key]?.result), value);
  },
);

When(
  "I open my experiment {string}",
  async function (this: ChemFoxWorld, contextId: string) {
    await this.goto(`/experiment/listing/${contextId}`);
    await this.page
      .getByRole("heading", { name: "Coal proximate analysis" })
      .waitFor({ state: "visible", timeout: 30_000 });
  },
);

Then(
  "I should see the method {string} with its standard {string}, still in progress",
  async function (this: ChemFoxWorld, method: string, standard: string) {
    for (const text of ["Requested methods", method, standard, "In progress"])
      await this.page.getByText(text, { exact: true }).first().waitFor({ state: "visible", timeout: 15_000 });
    // no lab work before the report is published
    assert.equal(await this.page.getByText("Pure mass (g)").count(), 0);
    assert.equal(await this.page.getByRole("tab", { name: /Calculations/ }).count(), 0);
  },
);

Then(
  "I should see the result row {string}",
  async function (this: ChemFoxWorld, cells: string) {
    const [method, ...rest] = cells.split(" | ");
    const row = this.page.getByRole("row").filter({ hasText: method });
    await row.first().waitFor({ state: "visible", timeout: 15_000 });
    const texts = await row.first().getByRole("cell").allInnerTexts();
    assert.deepEqual(texts.map((t) => t.trim()).slice(1), rest);
  },
);

Then(
  "the result row {string} should show the standard {string}",
  async function (this: ChemFoxWorld, method: string, standard: string) {
    const cell = this.page.getByRole("row").filter({ hasText: method }).first().getByRole("cell").first();
    assert.match(await cell.innerText(), new RegExp(`${method}\\s+${standard.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  },
);

Then("the report panel should be shown", async function (this: ChemFoxWorld) {
  await this.page
    .getByRole("link", { name: "Download PDF", exact: true })
    .waitFor({ state: "visible", timeout: 30_000 });
});

async function expectPdf(world: ChemFoxWorld, path: string) {
  const res = await world.page.request.get(`${runtime.baseUrl}${path}`);
  assert.equal(res.status(), 200, `${path} returned ${res.status()}`);
  assert.match(res.headers()["content-type"] ?? "", /application\/pdf/);
  assert.equal((await res.body()).subarray(0, 5).toString(), "%PDF-");
}

Then(
  "the staff report download for {string} should be a PDF",
  async function (this: ChemFoxWorld, contextId: string) {
    await expectPdf(this, `/internal/experiment/${contextId}/report?download=1`);
  },
);

Then(
  "the requester report download for {string} should be a PDF",
  async function (this: ChemFoxWorld, contextId: string) {
    await expectPdf(this, `/experiment/listing/${contextId}/report?download=1`);
  },
);
