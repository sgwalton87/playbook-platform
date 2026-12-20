import type { Page } from "@playwright/test";
import { createHash } from "node:crypto";

// Keep synthetic passwords inside the test runner. Only simulate the range API.
export async function mockPasswordRange(page: Page, flagged?: string) {
  const digest = flagged && createHash("sha1").update(flagged).digest("hex").toUpperCase();
  await page.route(/^https:\/\/api\.pwnedpasswords\.com\/range\/[A-F0-9]{5}$/, async route => {
    const blocked = digest && route.request().url().endsWith(digest.slice(0, 5));
    await route.fulfill({ status: 200, contentType: "text/plain",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: (blocked && digest ? digest.slice(5) : "A".repeat(35)) + ":7\r\n" });
  });
}
