import { expect, type Page, type Route } from "@playwright/test";
import { assertLocalSyntheticAuthTarget } from "./assertLocalSyntheticAuthTarget.mjs";

type DurableRecord = Readonly<{
  summary: string;
  revision: string;
  verification: unknown;
  receipts: number;
}>;
type Fixture = Readonly<{
  sourceOptionLabel: string;
  readDurable: () => Promise<DurableRecord>;
}>;

/** Only call with an already authenticated fictional Scholar in the verified isolated stack.
 * A trusted setup must seed the unique achievement and initial Record, and read verification
 * through the disposable database, not a mock or the summary response. No save in this helper.
 */
export async function assertM05RecordDraft(page: Page, fixture: Fixture) {
  assertLocalSyntheticAuthTarget();
  const app = new URL(process.env.PLAYWRIGHT_BASE_URL!);
  if (new URL(page.url()).origin !== app.origin) throw new Error("Unexpected application origin");
  const before = structuredClone(await fixture.readDurable());
  if (!before.summary || !before.revision || before.verification == null || !Number.isInteger(before.receipts)) {
    throw new Error("M05 fixture does not have a saved Record and verification evidence");
  }
  const routePattern = "**/api/record/summary*";
  const blockedWrites: string[] = [];
  const filter = async (route: Route) => {
    const url = new URL(route.request().url());
    if (url.origin !== app.origin || url.pathname !== "/api/record/summary" ||
        route.request().method() !== "GET") {
      blockedWrites.push("Unexpected summary request");
      await route.abort();
      return;
    }
    await route.continue();
  };
  await page.route(routePattern, filter);
  try {
    const ready = page.waitForResponse(resp => {
      const url = new URL(resp.url());
      return url.origin === app.origin && url.pathname === "/api/record/summary" &&
        resp.request().method() === "GET" && resp.ok();
    });
    await page.goto(new URL("/record", app).href);
    await ready;
    await expect(page).toHaveURL(new URL("/record", app).href);
    const panel = page.getByRole("region", { name: "My record summary" });
    const correction = panel.getByLabel("Draft a correction");
    await expect(correction).toHaveValue(before.summary);
    await panel.getByRole("button", { name: "Suggest wording from an achievement" }).click();
    await panel.getByLabel("Pick a saved achievement").selectOption({label: fixture.sourceOptionLabel});
    const edited = "Fictional M05 suggestion for the isolated acceptance test";
    await panel.getByLabel("Edit suggestion").fill(edited);
    await panel.getByRole("button", { name: "Decide later" }).click();
    await expect(correction).toHaveValue(before.summary);
    await panel.getByRole("button", { name: "Resume suggestion" }).click();
    await panel.getByRole("button", { name: "Use in draft" }).click();
    await expect(correction).toHaveValue(edited);
    expect(await fixture.readDurable()).toEqual(before);
    await panel.getByRole("button", { name: "Undo suggested wording" }).click();
    await expect(correction).toHaveValue(before.summary);
    await panel.getByRole("button", { name: "Suggest wording from an achievement" }).click();
    await panel.getByLabel("Pick a saved achievement").selectOption({label: fixture.sourceOptionLabel});
    await panel.getByRole("button", { name: "Dismiss suggestion" }).click();
    await expect(correction).toHaveValue(before.summary);
    await correction.fill("Fictional unsaved correction");
    await panel.getByRole("button", { name: "Review change" }).click();
    await panel.getByRole("button", { name: "Dismiss change" }).click();
    await page.reload();
    await expect(correction).toHaveValue(before.summary);
    expect(await fixture.readDurable()).toEqual(before);
    expect(blockedWrites).toEqual([]);
  } finally {
    await page.unroute(routePattern, filter);
  }
}
