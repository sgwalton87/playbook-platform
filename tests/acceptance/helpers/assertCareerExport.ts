import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";

export async function assertCareerExport(page: Page) {
  await page.goto("/journey");
  const menu = page.locator("details").filter({ has: page.locator("#career-heading") });
  await expect(menu).toBeVisible();
  await expect(menu).toHaveJSProperty("open", false);
  await menu.locator("summary#career-heading").click();
  await expect(menu).toHaveJSProperty("open", true);
  await menu.getByLabel("Career path 1", { exact: true }).fill("Stylist");
  await menu.getByLabel("Career path 2", { exact: true }).fill("Professional basketball player");
  await menu.getByLabel("First step 2", { exact: true }).fill("Meet a coach");
  await menu.getByLabel("Add option 1 to my goals").click();
  await menu.getByLabel("Add option 2 to my goals").click();
  await expect(menu.getByLabel("Goal history").locator("li")).toHaveCount(2);
  await menu.getByRole("button",{name:"Preview goal (PDF)"}).click();
  const dialog=page.getByRole("dialog");
  const contents=await dialog.innerText();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog.locator("a[download]").click(),
  ]);
  expect(download.suggestedFilename()).toBe("playbook-draft.pdf");
  expect((await readFile(await download.path())).subarray(0,5).toString()).toBe("%PDF-");
  expect(contents).toContain("Professional basketball player");
  expect(contents).toContain("Meet a coach");
  expect(contents).not.toContain("Stylist");
  await dialog.getByText("Close",{exact:true}).click();
  await menu.getByRole("button", { name: "Undo choice" }).click();
  await expect(menu.getByText("Current choice: Stylist", { exact: true })).toBeVisible();
  await expect(menu.getByLabel("Current goal text")).toHaveCount(0);
  await menu.getByLabel("Career path 1", {exact:true}).fill("Custom studio apprenticeship");
  for (const evidence of ["Portfolio review", "Mentor interview"]) {
    await menu.getByLabel("Evidence to gather 1", {exact:true}).fill(evidence);
    await menu.getByLabel("First step 1", {exact:true}).fill("Prepare for " + evidence);
    await menu.getByLabel("Add option 1 to my goals").click();
    await expect(menu.locator("[data-career-evidence]")).toContainText("No verified skill claimed");
  }
  for (const [action,expected,excluded] of [["Undo","Portfolio review","Mentor interview"],["Redo","Mentor interview","Portfolio review"]]){
    await menu.getByRole("button",{name:action+" choice"}).click();
    await menu.getByRole("button",{name:"Preview goal (PDF)"}).click();
    await expect(dialog).toContainText(action==="Undo"?"Plan version 3":"Plan version 4");
    await expect(dialog).toContainText("Prepare for "+expected);
    await expect(dialog).not.toContainText(excluded);
    await expect(dialog).toContainText("No verified skill claimed");
    await dialog.getByText("Close",{exact:true}).click();
  }
}
