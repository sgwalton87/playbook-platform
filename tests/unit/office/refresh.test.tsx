import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Office from "@/app/admin/Office";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabaseClient", () => ({ supabase: { rpc } }));
afterEach(() => { cleanup(); rpc.mockReset(); });

const snapshot = {
  data: {
    metrics: { Profiles: 36 },
    rows: [{ ref: "example1", label: "Example row", status: "Open", detail: "Dummy", kind: "Accounts" }],
    asOf: "2026-12-20T00:00:00Z",
  },
};

function expectRecordsHidden() {
  expect(screen.queryByText("Example row")).toBeNull();
  expect(screen.queryByText("36")).toBeNull();
  expect(screen.queryByText("Claim case")).toBeNull();
  expect(document.querySelector("a[download]")).toBeNull();
}

for (const area of ["reports", "people", "support"]) {
  for (const failure of ["denial", "offline"]) {
    it(area + " discards a late successful refresh after " + failure, async () => {
      let finish!: () => void;
      const delayed = new Promise(resolve => { finish = () => resolve(snapshot); });
      rpc.mockResolvedValueOnce(snapshot).mockReturnValueOnce(delayed);
      if (failure === "denial") {
        rpc.mockResolvedValueOnce({ ...snapshot, error: { message: "sensitive-db-message" } });
      } else {
        rpc.mockRejectedValueOnce(new Error("sensitive-db-message"));
      }

      render(<Office area={area} finance={false} />);
      expect(await screen.findByText("Example row")).toBeTruthy();
      expect(Boolean(document.querySelector("a[download]"))).toBe(area === "reports");
      expect(Boolean(screen.queryByText("Claim case"))).toBe(area === "support");

      const refresh = screen.getByRole("button", { name: "Refresh" });
      fireEvent.click(refresh);
      expectRecordsHidden();
      fireEvent.click(refresh);
      expect(await screen.findByRole("alert")).toBeTruthy();

      // Let the older authorized request finish after the newer failure.
      await act(async () => { finish(); await delayed; });
      expectRecordsHidden();
      expect(screen.queryByText(/sensitive-db-message/)).toBeNull();
      expect(screen.getByRole("alert")).toBeTruthy();
      expect(rpc).toHaveBeenCalledTimes(3);
    });
  }
}
