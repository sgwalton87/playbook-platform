import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import MissionAtlas from "@/app/admin/mission-atlas/MissionAtlas";

afterEach(cleanup);

it("offers a return route when the mission snapshot is missing", () => {
  render(<MissionAtlas snapshot={null} />);
  expect(screen.getByRole("link", { name: "Return to Morning Review" }).getAttribute("href"))
    .toBe("/admin/morning-review");
  expect(screen.getByLabelText("Select atlas JSON")).toBeTruthy();
});
