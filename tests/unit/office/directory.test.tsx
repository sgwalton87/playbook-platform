import { existsSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import Directory from "@/app/admin/Directory";
import { workspaces } from "@/lib/office/directory";
import AdminPage from "@/app/admin/page";
import { requirePlatformOperator } from "@/lib/auth/requirePlatformOperator";

vi.mock("@/app/admin/OfficeBar", () => ({ default: () => null }));
vi.mock("@/lib/auth/requirePlatformOperator", () => ({ requirePlatformOperator: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(url); },
  notFound: () => { throw new Error("denied"); },
}));

describe("production back office", () => {
  it("keeps every destination on this release", () => {
    for (const [, , , href] of workspaces) {
      expect(existsSync("app" + href.split("#")[0] + "/page.tsx"), href).toBe(true);
    }
  });
  it("requires an active operator before rendering", async () => {
    const check = vi.mocked(requirePlatformOperator);
    check.mockResolvedValueOnce({ authenticated: false, authorized: false });
    await expect(AdminPage()).rejects.toThrow("/login?next=/admin");
    check.mockResolvedValueOnce({ authenticated: true, authorized: false });
    await expect(AdminPage()).rejects.toThrow("denied");
    expect(check).toHaveBeenCalledWith({ requireActive: true });
  });
  it("starts with the directory and finds Brand Partner reviews", () => {
    render(<Directory />);
    expect(screen.getAllByRole("link")).toHaveLength(workspaces.length);
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "partner BRAND" } });
    expect(screen.getByRole("link").getAttribute("href")).toBe("/admin/verification");
    fireEvent.change(input, { target: { value: "no results" } });
    expect(screen.getByRole("status").textContent).toContain("No matching workspace");
  });
});
