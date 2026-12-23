import type { Page } from "@playwright/test";

/** Every page the browser tests visit, including a missing path for the 404 page. */
export const pages = [
  { name: "home", path: "/" },
  { name: "about", path: "/about" },
  { name: "services", path: "/services" },
  { name: "projects", path: "/projects" },
  { name: "training", path: "/training" },
  { name: "get-involved", path: "/get-involved" },
  { name: "contact", path: "/contact" },
  { name: "staff-billing", path: "/staff/billing" },
  { name: "not-found", path: "/this-page-does-not-exist" },
] as const;

declare global {
  interface Window {
    __cspViolations?: string[];
  }
}

const cspConsoleMessage = /content security policy|violat(?:e|es|ed).*policy/i;

/**
 * Record Content-Security-Policy violations on a page.
 *
 * Two sources are combined: the browser's `securitypolicyviolation` events, which
 * catch every kind of violation (inline scripts and styles, eval, Function, ...), and
 * console messages as a fallback. Call it before `page.goto`.
 */
export async function trackCspViolations(page: Page): Promise<() => Promise<string[]>> {
  const consoleViolations: string[] = [];
  page.on("console", (message) => {
    if (cspConsoleMessage.test(message.text())) consoleViolations.push(message.text());
  });
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.__cspViolations?.push(`${event.violatedDirective} blocked ${event.blockedURI}`);
    });
  });

  return async () => {
    const eventViolations = await page.evaluate(() => window.__cspViolations ?? []);
    return [...eventViolations, ...consoleViolations];
  };
}
