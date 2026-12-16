import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

const text = (path: string) => readFileSync(path, "utf8");
const digest = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
const binding = JSON.parse(text("pbos/readiness/048-canon-design.json"));
const manifest = JSON.parse(text(binding.manifest));
const map = "docs/design/CANONICAL_ROUTE_MAP.md";
const contract = text("docs/design/canon/product-shell/README.md");

it("binds the current route inventory to documented responsive patterns", () => {
  const pages = readdirSync("app", {recursive:true, encoding:"utf8"})
    .map(file => file.replaceAll("\\", "/"))
    .filter(file => !file.startsWith("api/") && /(^|\/)page\.[jt]sx?$/.test(file));
  expect(pages.length).toBe(binding.routeCount);
  expect(manifest.routeCount).toBe(pages.length);
  const routes = pages.map(file => {
    const route = ("/"+file).replace(/\/page\.[jt]sx?$/, "").replace(/\/\([^)]+\)/g, "") || "/";
    const row = text(map).split("\n").filter(line => line.includes(`| \`${route}\` | \`app/${file}\` |`));
    expect(row, route).toHaveLength(1);
    expect(row[0]).toContain("PGDS-001");
    expect(contract).toContain(`| ${manifest.patterns[route]} |`);
    return route;
  });
  expect(Object.keys(manifest.patterns).sort()).toEqual(routes.sort());
  for (const state of manifest.requiredStates) expect(contract).toContain(`| ${state} |`);
});

it("preserves the approved boards and checks the design record", () => {
  expect(Object.keys(manifest.referenceHashes)).toHaveLength(2);
  for (const [path, hash] of Object.entries(manifest.referenceHashes)) expect(digest(path)).toBe(hash);
  expect(digest(binding.manifest)).toBe(binding.manifestSha256);
  expect(digest(map)).toBe(binding.routeMapSha256);
  expect(manifest.governedRevision).toBe(binding.governedRevision);
});
