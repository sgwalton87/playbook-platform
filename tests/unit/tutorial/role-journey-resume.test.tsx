import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import RoleJourneyDashboard from "@/components/guided/RoleJourneyDashboard";
import { PLAYBOOK_ROLES, type PlaybookRole } from "@/lib/roles/registry";
import { guided } from "@/lib/tutorial";

const key = (role: PlaybookRole) => "playbook-journey-screen:" + role;
const tour = (role: PlaybookRole) => <StrictMode><RoleJourneyDashboard role={role}/></StrictMode>;
const step = (n: number) => screen.getByRole("button", {name:new RegExp("^Step "+n+":")});
const settle = () => act(() => { vi.runOnlyPendingTimers(); });
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); sessionStorage.clear(); });

it.each(Object.keys(PLAYBOOK_ROLES) as PlaybookRole[])("resumes %s without overwriting the preview or recording completion",role=>{
  sessionStorage.setItem(key(role),"3");
  const writes=vi.spyOn(Storage.prototype,"setItem");
  const view=render(tour(role));
  settle();
  expect(screen.getByRole("heading").textContent).toBe(guided[role][3].title);
  expect(writes).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(/Preview next play/));
  expect(step(5).getAttribute("aria-current")).toBe("step");
  fireEvent.click(screen.getByText("Previous play"));
  fireEvent.click(step(2));
  expect(writes.mock.calls).toEqual([[key(role),"4"],[key(role),"3"],[key(role),"1"]]);
  view.unmount();
  render(tour(role));
  settle();
  expect(step(2).getAttribute("aria-current")).toBe("step");
});

it("a tap before deferred restoration wins",()=>{
  sessionStorage.setItem(key("scholar"),"4");
  render(tour("scholar"));
  fireEvent.click(step(3));
  settle();
  expect(step(3).getAttribute("aria-current")).toBe("step");
  expect(sessionStorage.getItem(key("scholar"))).toBe("2");
});

it("does not carry step or hidden tip into another role",()=>{
  const view=render(tour("mentor"));
  settle();
  fireEvent.click(step(4));
  fireEvent.click(screen.getByLabelText("Hide tip"));
  view.rerender(tour("family"));
  expect(step(1).getAttribute("aria-current")).toBe("step");
  expect(screen.getByLabelText("Coach guidance")).toBeTruthy();
  settle();
  expect(sessionStorage.getItem(key("family"))).toBeNull();
  expect(sessionStorage.getItem(key("mentor"))).toBe("3");
});

it("ignores invalid storage and remains navigable when writes are denied",()=>{
  sessionStorage.setItem(key("family"),"99");
  vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw new Error("disabled");});
  render(tour("family"));
  settle();
  expect(step(1).getAttribute("aria-current")).toBe("step");
  fireEvent.click(step(5));
  expect(step(5).getAttribute("aria-current")).toBe("step");
});
