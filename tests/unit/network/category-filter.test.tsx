import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ConnectionsPage from "@/app/connections/page";

const mock = vi.hoisted(() => {
  const first = { id: "other-a", username: "river", full_name: "River" };
  const second = { id: "other-b", username: "oak", full_name: "Oak" };
  const labels = new Map([
    ["connection-a", ["Favorites", " Robotics "]],
    ["connection-b", ["Friends", "Favorites"]],
  ]);
  const originalLabels = [...labels.entries()];
  let delayed: Promise<void> | undefined;
  const authListeners = new Set<(event: string, session: { user: { id: string } } | null) => void>();
  const router = { replace: vi.fn() };
  const resolve = (data: unknown) => Promise.resolve({ data, error: null });
  return {
    authListeners, router,
    delayReads: (gate: Promise<void>) => { delayed = gate; },
    resetLabels: () => {
      delayed = undefined;
      labels.clear();
      for (const [id, values] of originalLabels) labels.set(id, values);
    },
    supabase: {
      auth: {
        getUser: () => resolve({ user: { id: "owner" } }),
        onAuthStateChange: (listener: (event: string, session: { user: { id: string } } | null) => void) => {
          authListeners.add(listener);
          queueMicrotask(() => listener("INITIAL_SESSION", { user: { id: "owner" } }));
          return { data: { subscription: { unsubscribe: () => authListeners.delete(listener) } } };
        },
      },
      from: (table: string) => ({
        select: () => ({ eq: () => table === "user_connections"
          ? resolve([{ id: "connection-a", connected_user_id: first.id }, { id: "connection-b", connected_user_id: second.id }])
          : { eq: () => resolve([]) } }),
      }),
      rpc: vi.fn((name: string, args: { connection_id?: string; labels?: string[] }) => {
        if (name === "get_network_member_identities") return resolve([first, second]);
        if (name === "get_connection_categories") {
          return Promise.resolve(delayed).then(() => resolve({
            labels: labels.get(args.connection_id ?? "") ?? [], revision: "1",
          }));
        }
        if (name === "save_connection_categories" && args.connection_id && args.labels) {
          labels.set(args.connection_id, args.labels);
          return resolve({ labels: args.labels, revision: "2" });
        }
        return resolve([]);
      }),
    },
  };
});

vi.mock("next/navigation", () => ({ useRouter: () => mock.router, usePathname: () => "/connections" }));
vi.mock("@/lib/supabaseClient", () => ({ supabase: mock.supabase }));

afterEach(() => { cleanup(); mock.resetLabels(); mock.supabase.rpc.mockClear(); });

it("filters overlapping private categories only in Connected, and clears them on account loss", async () => {
  render(<ConnectionsPage />);
  expect(screen.queryByRole("combobox", { name: "Private category" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Connected" }));
  const filter = await screen.findByRole("combobox", { name: "Private category" });
  await within(filter).findByRole("option", { name: "Friends" });
  fireEvent.change(filter, { target: { value: "favorites" } });
  expect(screen.getByRole("heading", { name: "River" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Oak" })).toBeTruthy();
  fireEvent.change(filter, { target: { value: "friends" } });
  expect(screen.queryByRole("heading", { name: "River" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Oak" })).toBeTruthy();
  expect(mock.supabase.rpc.mock.calls.every(([name]) => !/^(save|send|remove)/.test(name))).toBe(true);

  await act(async () => { for (const listener of mock.authListeners) listener("SIGNED_OUT", null); });
  expect(within(filter).queryByRole("option", { name: "Friends" })).toBeNull();
});

it("keeps a different card's unsaved draft mounted during a same-owner category refresh", async () => {
  render(<ConnectionsPage />);
  fireEvent.click(screen.getByRole("button", { name: "Connected" }));
  const filter = await screen.findByRole("combobox", { name: "Private category" });
  await within(filter).findByRole("option", { name: "Favorites" });
  fireEvent.change(filter, { target: { value: "favorites" } });
  for (const name of ["River", "Oak"]) {
    fireEvent.click(screen.getByRole("button", { name: `Edit private categories for ${name}` }));
    await screen.findByRole("region", { name: `Private categories for ${name}` });
  }
  const river = within(screen.getByRole("region", { name: "Private categories for River" }));
  const oak = within(screen.getByRole("region", { name: "Private categories for Oak" }));
  fireEvent.click(river.getByRole("button", { name: "Friends" }));
  fireEvent.click(oak.getByRole("button", { name: "Classmates" }));
  let release = () => {};
  mock.delayReads(new Promise<void>(resolve => { release = resolve; }));
  fireEvent.click(river.getByRole("button", { name: "Save categories" }));
  await waitFor(() => expect(mock.supabase.rpc.mock.calls.some(([name]) => name === "save_connection_categories")).toBe(true));
  await river.findByText("Categories saved");
  expect(oak.getByRole("button", { name: "Classmates" }).getAttribute("aria-pressed")).toBe("true");
  await act(async () => { release(); });
  expect(oak.getByRole("button", { name: "Classmates" }).getAttribute("aria-pressed")).toBe("true");
});
