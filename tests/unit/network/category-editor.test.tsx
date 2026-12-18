import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import CategoryEditor from "@/components/network/CategoryEditor";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabaseClient", () => ({
  supabase: { rpc, auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }) } },
}));
afterEach(() => { cleanup(); rpc.mockReset(); });
const snapshot = (labels: string[], revision: string | null) => ({ data: { labels, revision }, error: null });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
async function open() {
  rpc.mockResolvedValueOnce(snapshot(["Friends"], "first"));
  render(<CategoryEditor ownerId="owner" connectionId="row" name="Lee" />);
  click("Edit private categories for Lee");
  await screen.findByText("Friends");
  expect(rpc).toHaveBeenCalledWith("get_connection_categories", { connection_id: "row" });
}

it("saves overlapping categories and reuses the original request after a lost response", async () => {
  await open();
  click("Classmates");
  fireEvent.change(screen.getByLabelText("Custom category"), { target: { value: " Lab " } });
  click("Add");
  rpc.mockRejectedValueOnce(new Error("Lost response"));
  click("Save categories");
  await screen.findByText("Retry save");
  expect(screen.queryByText("Categories saved")).toBeNull();
  const labels = ["Friends", "Classmates", "Lab"];
  expect(rpc).toHaveBeenLastCalledWith("save_connection_categories", {
    connection_id: "row", expected_revision: "first", request_id: expect.any(String), labels,
  });
  rpc.mockResolvedValueOnce(snapshot(labels, "second"));
  click("Retry save");
  await screen.findByText("Categories saved");
  expect(rpc.mock.calls[2]).toEqual(rpc.mock.calls[1]);
  click("Close");
  rpc.mockResolvedValueOnce(snapshot(labels, "second"));
  click("Edit private categories for Lee");
  expect((await screen.findByRole("button", { name: "Lab" })).getAttribute("aria-pressed")).toBe("true");
});

it("preserves stale selections until explicit reload, without resubmitting", async () => {
  await open();
  click("Teammates");
  rpc.mockResolvedValueOnce({ error: { code: "P0001" } });
  click("Save categories");
  await screen.findByText("Discard draft and reload");
  expect(screen.getByRole("button", { name: "Teammates" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByText("Save categories")).toBeNull();
  rpc.mockResolvedValueOnce(snapshot(["Favorites"], "winner"));
  click("Discard draft and reload");
  expect((await screen.findByRole("button", { name: "Favorites" })).getAttribute("aria-pressed")).toBe("true");
  expect(rpc).toHaveBeenCalledTimes(3);
});

it("clears private values and prevents retries when access is revoked", async () => {
  await open();
  click("Friends");
  rpc.mockResolvedValueOnce({ error: { code: "42501" } });
  click("Save categories");
  await screen.findByText(/Access changed/);
  expect(screen.queryByText("Friends")).toBeNull();
  expect(screen.queryByText("Retry save")).toBeNull();
  expect(rpc.mock.calls[1][1].labels).toEqual([]);
});
