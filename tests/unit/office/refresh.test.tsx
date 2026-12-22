import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import Office from "@/app/admin/Office";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabaseClient", () => ({ supabase: { rpc } }));
const revoke = vi.fn();
beforeEach(() => {
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = () => "blob:summary";
    static revokeObjectURL = revoke;
  });
});
afterEach(() => { cleanup(); rpc.mockReset(); revoke.mockClear(); vi.unstubAllGlobals(); });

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
  expect(screen.queryByLabelText("Report CSV")).toBeNull();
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
      if (area === "reports") await screen.findByText(/Download totals/);
      expect(Boolean(document.querySelector("a[download]"))).toBe(area === "reports");
      expect(Boolean(screen.queryByText("Claim case"))).toBe(area === "support");

      const refresh = screen.getByRole("button", { name: "Refresh" });
      fireEvent.click(refresh);
      if (area === "reports") expect(revoke).toHaveBeenCalledWith("blob:summary");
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

it.each([
  ["Claim case", 403, "42501"],
  ["Create case", 401, "PGRST301"],
  ["Refresh", 400, "42501"],
] as const)("removes support records and drafts after access denial on %s", async (action, status, code) => {
  rpc.mockResolvedValueOnce(snapshot).mockResolvedValueOnce({
    data: null, status, error: { code, message: "private error detail" },
  });
  render(<Office area="support" finance={false} />);
  await screen.findByText("Example row");
  fireEvent.click(screen.getByText("Open a case"));
  fireEvent.change(screen.getByLabelText("Issue and reference"), { target: { value: "Private draft" } });
  fireEvent.change(screen.getByLabelText("Search records"), { target: { value: "Private query" } });
  fireEvent.click(screen.getByRole("button", { name: action }));
  await screen.findByRole("alert");
  expectRecordsHidden();
  expect(screen.queryByDisplayValue("Private draft")).toBeNull();
  expect(screen.queryByDisplayValue("Private query")).toBeNull();
  expect(screen.queryByText(/private error detail/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Create case" })).toBeNull();
  expect(screen.getByRole("button", { name: "Recheck access" })).toBeTruthy();
  expect(rpc).toHaveBeenCalledTimes(2);
});

it("keeps the revocation notice and removes the report download on permission denial", async () => {
  rpc.mockResolvedValueOnce(snapshot).mockResolvedValueOnce({
    data: null, status: 403, error: { code: "42501" },
  });
  render(<Office area="reports" finance={false} />);
  await screen.findByText("Example row");
  await screen.findByText(/Download totals/);
  expect(document.querySelector("a[download]")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  expect((await screen.findByRole("alert")).textContent).toContain("Records unavailable");
  expectRecordsHidden();
  expect(screen.getByRole("button", { name: "Recheck access" })).toBeTruthy();
});

function visibility(state: "hidden" | "visible") {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  fireEvent(document, new Event("visibilitychange"));
}
afterEach(() => { vi.restoreAllMocks(); });

it("removes an existing export when hidden and rechecks revocation before restoring reports", async () => {
  let finish!: () => void;
  const pending = new Promise(resolve => { finish = () => resolve({status:403,error:{code:"42501"}}); });
  rpc.mockResolvedValueOnce(snapshot).mockReturnValueOnce(pending);
  render(<Office area="reports" finance={false}/>);
  await screen.findByText("Example row");
  visibility("hidden");
  expectRecordsHidden();
  expect(rpc).toHaveBeenCalledTimes(1);
  visibility("visible");
  visibility("visible");
  expectRecordsHidden();
  expect(rpc).toHaveBeenCalledTimes(2);
  await act(async () => { finish(); await pending; });
  expect(screen.getByRole("button",{name:"Recheck access"})).toBeTruthy();
  expectRecordsHidden();
});

it("rejects a stale pre-hide read after an offline resume, then recovers through a fresh read", async () => {
  let finish!: () => void;
  const stale = new Promise(resolve => { finish = () => resolve(snapshot); });
  rpc.mockReturnValueOnce(stale).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(snapshot);
  render(<Office area="people" finance={false}/>);
  visibility("hidden");
  visibility("visible");
  await act(async () => { finish(); await stale; });
  expectRecordsHidden();
  expect(screen.getByRole("alert")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Refresh"}));
  await screen.findByText("Example row");
  expect(rpc).toHaveBeenCalledTimes(3);
});

it("does not load a hidden tab until it is visible", async () => {
  visibility("hidden");
  rpc.mockResolvedValue(snapshot);
  render(<Office area="reports" finance={false}/>);
  expect(rpc).not.toHaveBeenCalled();
  visibility("visible");
  await screen.findByText("Example row");
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("pauses support on pagehide and never replays a case on history restore", async () => {
  rpc.mockResolvedValueOnce(snapshot).mockRejectedValueOnce(new Error("lost")).mockResolvedValueOnce(snapshot);
  render(<Office area="support" finance={false}/>);
  await screen.findByText("Example row");
  fireEvent.click(screen.getByText("Open a case"));
  fireEvent.change(screen.getByLabelText("Issue and reference"),{target:{value:"Private request"}});
  fireEvent.click(screen.getByRole("button",{name:"Create case"}));
  await screen.findByText(/Case creation unconfirmed/);
  fireEvent(window,new Event("pagehide"));
  expectRecordsHidden();
  expect(screen.queryByDisplayValue("Private request")).toBeNull();
  fireEvent(window,new PageTransitionEvent("pageshow",{persisted:true}));
  await screen.findByText("Example row");
  expect(rpc).toHaveBeenCalledTimes(3);
  expect(rpc.mock.calls.filter(([,args]) => args.command)).toHaveLength(1);
  expect(screen.getByDisplayValue("Private request")).toBeTruthy();
  rpc.mockResolvedValueOnce({data:{saved:true}}).mockResolvedValueOnce(snapshot);
  fireEvent.click(screen.getByText("Open a case"));
  fireEvent.click(screen.getByRole("button",{name:"Create case"}));
  await screen.findByText(/Case updated/);
  const commands = rpc.mock.calls.filter(([,args]) => args.command);
  expect(commands).toHaveLength(2);
  expect(commands[1][1].command.requestId).toBe(commands[0][1].command.requestId);
  expect(screen.queryByDisplayValue("Private request")).toBeNull();
});

it("offers a native file share, retains CSV on cancellation and never reports a successful save", async () => {
  const share = vi.fn().mockRejectedValue(new DOMException("Canceled", "AbortError"));
  vi.stubGlobal("navigator", { canShare: () => true, share });
  rpc.mockResolvedValueOnce(snapshot);
  render(<Office area="reports" finance={false} />);
  fireEvent.click(await screen.findByText("Share or save to Files"));
  expect(await screen.findByText("Sharing canceled.")).toBeTruthy();
  expect(share.mock.calls[0][0].files[0].name).toBe("playbook-summary.csv");
  expect((screen.getByLabelText("Report CSV") as HTMLTextAreaElement).value).not.toContain("example1");
  expect(document.querySelector("a[download]")?.getAttribute("href")).toBe("blob:summary");
});
