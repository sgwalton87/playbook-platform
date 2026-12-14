import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";

export async function assertCareerExport(page: Page) {
  await page.goto("/journey");
  const menu = page.locator("details").filter({ has: page.locator("#career-heading") });
  await expect(menu).toBeVisible();
  await expect(menu).toHaveJSProperty("open", false);
  await menu.locator("summary").click();
  await menu.getByLabel("Career path 1", { exact: true }).fill("Stylist");
  await menu.getByLabel("Career path 2", { exact: true }).fill("Professional basketball player");
  await menu.getByLabel("First step 2", { exact: true }).fill("Meet a coach");
  await menu.getByLabel("Add option 1 to my goals").click();
  await menu.getByLabel("Add option 2 to my goals").click();
  await expect(menu.getByLabel("Goal history").locator("li")).toHaveCount(2);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    menu.getByRole("button", { name: "Download goal (.txt)", exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("career-goal.txt");
  const contents = await readFile(await download.path(), "utf8");
  expect(contents).toContain("Professional basketball player");
  expect(contents).toContain("Meet a coach");
  expect(contents).not.toContain("Stylist");
  await expect(menu.getByLabel("Current goal text")).toHaveValue(contents);
  await menu.getByRole("button", { name: "Undo choice" }).click();
  await expect(menu.getByText("Current choice: Stylist", { exact: true })).toBeVisible();
  await expect(menu.getByLabel("Current goal text")).toHaveCount(0);
}
