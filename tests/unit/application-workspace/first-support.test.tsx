import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Dashboard from "@/components/application-workspace/ApplicationWorkspaceDashboard";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    rpc,
    auth: { getUser: async () => ({ data: { user: { id: "test-scholar" } } }) },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { profile_mode: "scholar", role: "scholar" }, error: null }),
        }),
      }),
    }),
  },
}));

afterEach(() => { window.history.replaceState(null, "", "/"); cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks(); });

it("unlocks the support form after the first workspace without a reload or a send", async () => {
  rpc.mockResolvedValue({data:[],error:null});
  const workspace = {id:"one",opportunity_name:"Summer placement",status:"building",delivery_state:"DELIVERED"};
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({workspaces:[]}))
    .mockResolvedValueOnce(Response.json({ok:true}))
    .mockResolvedValueOnce(Response.json({workspaces:[workspace]}))
    .mockResolvedValueOnce(Response.json({workspaces:[workspace],relationships:[{
      id:"helper",supporter_email:"mentor@example.org",relationship:"mentor"
    }],categories:["OTHER"]}));
  vi.stubGlobal("fetch", fetch);
  window.history.replaceState(null, "", "/application-workspaces#new-application");
  render(<Dashboard />);
  const form = await screen.findByRole("form",{name:"Create application workspace"});
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Opportunity name")));
  expect(form.id).toBe("new-application");
  expect(screen.queryByRole("link",{name:"Create an application workspace"})).toBeNull();
  fireEvent.change(screen.getByLabelText("Opportunity name"),{target:{value:"Summer placement"}});
  fireEvent.submit(form);
  await screen.findByRole("option",{name:"Summer placement"});
  expect(screen.getByRole("link",{name:"Start a support request"}).getAttribute("href")).toBe("/application-workspaces?view=request");
  expect((screen.getByLabelText(/Authorized supporter/) as HTMLSelectElement).value).toBe("");
  expect(fetch.mock.calls.filter(([,o])=>o?.method==="POST").map(([url])=>url)).toEqual(["/api/application-workspaces"]);
});

it("keeps the labeled form readable and prevents creation when PBOS is unavailable", async () => {
  rpc.mockResolvedValue({data:[],error:null});
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({workspaces:[],writesAvailable:false}));
  vi.stubGlobal("fetch", fetch);
  render(<Dashboard />);
  const form = await screen.findByRole("form",{name:"Create application workspace"});
  for (const name of ["Opportunity name","Opportunity type","Deadline"]) {
    const field = screen.getByLabelText(name) as HTMLInputElement;
    expect(field.disabled).toBe(true);
    expect(field.closest("label")?.style.color).toBe("rgb(16, 36, 63)");
  }
  expect(screen.getByRole("link",{name:"browse opportunities"}).getAttribute("href")).toBe("/opportunities");
  fireEvent.submit(form);
  expect(fetch).toHaveBeenCalledTimes(1);
});
