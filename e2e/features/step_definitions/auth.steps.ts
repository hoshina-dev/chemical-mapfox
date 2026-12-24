import assert from "node:assert/strict";

import { DataTable, Given, Then, When } from "@cucumber/cucumber";
import type { Locator } from "playwright";

import {
  addOrg,
  addUser,
  CHEMFOX_ORG_ID,
  findUserByEmail,
  type CustApiRole,
} from "../support/fixtures.js";
import type { ChemFoxWorld } from "../support/world.js";

function loginForm(world: ChemFoxWorld): Locator {
  return world.page
    .locator("form")
    .filter({ has: world.page.getByRole("button", { name: "Sign in" }) });
}

function registerForm(world: ChemFoxWorld): Locator {
  return world.page
    .locator("form")
    .filter({ has: world.page.getByRole("button", { name: "Create account" }) });
}

/**
 * Click `trigger` until `reveals` becomes visible. In dev mode React hydration
 * can lag a freshly navigated page, so a click on an interactive-only control
 * (a Mantine tab, menu trigger, …) is a no-op until its handler is attached.
 * Retrying the click absorbs that race.
 */
async function clickUntilVisible(
  trigger: Locator,
  reveals: Locator,
  attempts = 25,
): Promise<void> {
  for (let i = 0; i < attempts; i += 1) {
    await trigger.click();
    try {
      await reveals.waitFor({ state: "visible", timeout: 1000 });
      return;
    } catch {
      // not hydrated yet — try again
    }
  }
  await reveals.waitFor({ state: "visible", timeout: 5000 });
}

async function fillSignIn(
  world: ChemFoxWorld,
  email: string,
  password: string,
): Promise<void> {
  await world.goto("/login");
  const form = loginForm(world);
  await form.locator('input[name="email"]').fill(email);
  await form.locator('input[name="password"]').fill(password);
  await form.getByRole("button", { name: "Sign in" }).click();
}

// --- data setup ----------------------------------------------------------

Given(
  "the following users exist:",
  function (this: ChemFoxWorld, table: DataTable) {
    for (const row of table.hashes()) {
      addUser({
        name: row.name,
        email: row.email,
        password: row.password,
        role: (row.role as CustApiRole) || "user",
        organization: row.organization || undefined,
      });
    }
  },
);

Given(
  "the following organizations exist:",
  function (this: ChemFoxWorld, table: DataTable) {
    for (const row of table.hashes()) {
      addOrg(row.name);
    }
  },
);

Given("I am not signed in", async function (this: ChemFoxWorld) {
  // A fresh browser context, not cleared cookies: a request still running on the old
  // page (e.g. right after publishing) renews the session cookie when it returns, even
  // after clearCookies(), and would sign the old user back in. A new context has its
  // own cookie jar. Only the language choice carries over.
  const old = this.context;
  const localeCookies = (await old.cookies()).filter((cookie) => cookie.name === "NEXT_LOCALE");
  const browser = old.browser();
  if (!browser) throw new Error("no browser for a fresh context");
  this.context = await browser.newContext();
  if (localeCookies.length > 0) {
    await this.context.addCookies(localeCookies);
  }
  this.page = await this.context.newPage();
  await old.close();
});

// --- login ---------------------------------------------------------------

When(
  "I sign in with email {string} and password {string}",
  async function (this: ChemFoxWorld, email: string, password: string) {
    await fillSignIn(this, email, password);
  },
);

Given(
  "I am signed in as {string} with password {string}",
  async function (this: ChemFoxWorld, email: string, password: string) {
    await fillSignIn(this, email, password);
    // Wait until the redirect away from the login page lands somewhere.
    await this.page.waitForURL((url) => new URL(url).pathname !== "/login", {
      timeout: 30_000,
    });
  },
);

// --- registration --------------------------------------------------------

async function fillRegistration(
  world: ChemFoxWorld,
  name: string,
  email: string,
  password: string,
): Promise<Locator> {
  await world.goto("/login");
  const form = registerForm(world);
  await clickUntilVisible(
    world.page.getByRole("tab", { name: "Register" }),
    form.locator('input[name="name"]'),
  );
  await form.locator('input[name="name"]').fill(name);
  await form.locator('input[name="email"]').fill(email);
  await form.locator('input[name="password"]').fill(password);
  return form;
}

When(
  "I register as {string} with email {string} password {string}",
  async function (
    this: ChemFoxWorld,
    name: string,
    email: string,
    password: string,
  ) {
    const form = await fillRegistration(this, name, email, password);
    await form.getByRole("checkbox", { name: /Terms of Service/ }).check();
    await form.getByRole("button", { name: "Create account" }).click();
  },
);

When(
  "I try to register as {string} with email {string} password {string} without accepting the terms",
  async function (
    this: ChemFoxWorld,
    name: string,
    email: string,
    password: string,
  ) {
    const form = await fillRegistration(this, name, email, password);
    await form.getByRole("button", { name: "Create account" }).click();
  },
);

Then(
  "the terms of service checkbox links to the terms PDF",
  async function (this: ChemFoxWorld) {
    const link = registerForm(this).getByRole("link", {
      name: "Terms of Service",
    });
    assert.match((await link.getAttribute("href")) ?? "", /\.pdf$/);
  },
);

Then(
  "no account should exist for {string}",
  function (this: ChemFoxWorld, email: string) {
    assert.equal(findUserByEmail(email), undefined);
  },
);

Then(
  "the user {string} should belong to organization {string}",
  function (this: ChemFoxWorld, email: string, organizationName: string) {
    // "CHEMFOX_ORG" is a human-readable alias for the fixture's real
    // CHEMFOX_ORG_ID (a UUID) — keeps the Gherkin spec readable without
    // hardcoding a UUID that'd go stale if the fixture id ever changes.
    const organizationId =
      organizationName === "CHEMFOX_ORG" ? CHEMFOX_ORG_ID : organizationName;
    const user = findUserByEmail(email);
    assert.ok(user, `expected user ${email} to exist in the fixture store`);
    assert.ok(
      user.organizationIds.includes(organizationId),
      `expected ${email} to belong to ${organizationId}, got [${user.organizationIds.join(", ")}]`,
    );
    if (organizationId === CHEMFOX_ORG_ID) {
      assert.equal(user.organizationIds[0], CHEMFOX_ORG_ID);
    }
  },
);

// --- logout --------------------------------------------------------------

When("I log out", async function (this: ChemFoxWorld) {
  const logoutItem = this.page.getByRole("menuitem", { name: "Log out" });
  await clickUntilVisible(
    this.page.getByRole("button", { name: "User menu" }),
    logoutItem,
  );
  await logoutItem.click();
});
