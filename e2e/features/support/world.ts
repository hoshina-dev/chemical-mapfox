import { setWorldConstructor, World } from "@cucumber/cucumber";
import type { BrowserContext, Page } from "playwright";

import { runtime } from "./runtime.js";

/**
 * Per-scenario world. Holds the Playwright browser context + page; the shared
 * Browser instance lives in the hooks (created once in BeforeAll).
 */
export class ChemFoxWorld extends World {
  context!: BrowserContext;
  page!: Page;
  /**
   * One browser session per signed-in user (by email), like separate windows: a user
   * signs in once and stays signed in; switching users switches session, never logs out.
   */
  sessions = new Map<string, { context: BrowserContext; page: Page }>();
  /** Every context opened in this scenario, closed in After. */
  contexts: BrowserContext[] = [];

  /** Open a fresh, signed-out session (keeping the language cookie) and use it. */
  async newSession(): Promise<void> {
    const locale = (await this.context.cookies()).filter((c) => c.name === "NEXT_LOCALE");
    const browser = this.context.browser();
    if (!browser) throw new Error("no browser for a new session");
    this.context = await browser.newContext();
    this.contexts.push(this.context);
    if (locale.length > 0) await this.context.addCookies(locale);
    this.page = await this.context.newPage();
  }

  /** Whether the current session belongs to a signed-in user. */
  get signedIn(): boolean {
    return [...this.sessions.values()].some((s) => s.context === this.context);
  }

  get baseUrl(): string {
    return runtime.baseUrl;
  }

  /** Navigate to an app-relative path (e.g. "/experiment/listing"). */
  async goto(pathname: string): Promise<void> {
    const target = pathname.startsWith("http")
      ? pathname
      : `${this.baseUrl}${pathname.startsWith("/") ? "" : "/"}${pathname}`;
    await this.page.goto(target, { waitUntil: "domcontentloaded" });
  }

  /** The current path (without origin/query) the browser is on. */
  currentPath(): string {
    return new URL(this.page.url()).pathname;
  }
}

setWorldConstructor(ChemFoxWorld);
