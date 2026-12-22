import { render, cleanup, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import StudioHeader from "@/components/studio/StudioHeader";
import { getStudioStatus } from "@/lib/studio/studioStatus";

afterEach(cleanup);

it("identifies missing Studio telemetry without suggesting successful builds", () => {
  render(<StudioHeader status={getStudioStatus()} />);
  const badge = screen.getByRole("status");
  expect(badge.textContent).toBe("Build status unavailable");
  expect(screen.getByText(/Studio has no live build data/)).toBeTruthy();
  expect(document.body.textContent).not.toContain("🟢");
});

it("shows a supplied build result without the missing-data notice", () => {
  render(<StudioHeader status={{ ...getStudioStatus(), build: "Failed" }} />);
  expect(screen.getByRole("status").textContent).toBe("Build: Failed");
  expect(screen.queryByText(/Studio has no live build data/)).toBeNull();
});
