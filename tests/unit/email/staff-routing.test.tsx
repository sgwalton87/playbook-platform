import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import StaffEmailDirectory from "@/app/admin/email-directory/page";
import { routingGroups, staffDirectory, staffRouting } from "@/lib/email/staffRouting";
import { findSections } from "@/lib/office/sections";

afterEach(cleanup);

it("links the existing Communications workspace to the operator directory",()=>{
  const area=findSections("contact directory").find(item=>item.id==="communications");
  expect(area?.links.some(([,url])=>url==="/admin/email-directory")).toBe(true);
  render(<StaffEmailDirectory/>);
  expect(screen.getByRole("link",{name:/Communications/}).getAttribute("href")).toBe("/admin?area=communications");
  for(const name of routingGroups) expect(screen.getByRole("region",{name})).toBeTruthy();
});

it("covers every mailbox once and avoids compose links to automated senders",()=>{
  render(<StaffEmailDirectory/>);
  expect(screen.getAllByRole("article")).toHaveLength(staffDirectory.length);
  for(const box of staffDirectory){
    expect(screen.getByText(box.address)).toBeTruthy();
    const link=screen.queryByRole("link",{name:box.address});
    if(staffRouting[box.key].group==="Automated senders") expect(link).toBeNull();
    else expect(link?.getAttribute("href")).toBe("mailto:"+box.address);
  }
  expect(screen.getAllByText("Practice scenario")).toHaveLength(staffDirectory.length);
});

it("finds training examples, handles missing terms and restores the full list",()=>{
  render(<StaffEmailDirectory/>);
  const input=screen.getByRole("searchbox");
  fireEvent.change(input,{target:{value:"LOR@PLAYBOOKSERIESINC.ORG"}});
  expect(screen.getByRole("link",{name:"LOR@playbookseriesinc.org"})).toBeTruthy();
  fireEvent.click(screen.getByText("Practice scenario"));
  expect(screen.getByText(/Keep drafts, letters/)).toBeTruthy();
  fireEvent.change(input,{target:{value:"no_such_inbox"}});
  expect(screen.getByRole("status").textContent).toContain("No match");
  fireEvent.click(screen.getByRole("button",{name:"Clear search"}));
  expect(screen.getAllByRole("article")).toHaveLength(staffDirectory.length);
});

it("keeps the Hostinger routing inventory unique and separate from sender permissions", async()=>{
  const { playbookEmails } = await import("@/lib/email/emailConfig");
  expect(Object.keys(playbookEmails)).toHaveLength(10);
  expect(staffDirectory).toHaveLength(35);
  expect(new Set(staffDirectory.map(box=>box.address.toLowerCase())).size).toBe(35);
  expect(staffDirectory.filter(box=>staffRouting[box.key].group==="Named contacts").map(box=>box.key)).toEqual(["founder","leadership"]);
  expect(staffDirectory.filter(box=>staffRouting[box.key].group==="Automated senders").map(box=>box.key).sort()).toEqual(["alerts","noreply","notifications"]);
  expect(staffRouting.connect.action).toContain("privacy");
  expect(staffRouting.privacy.example).toContain("deletion");
  expect(staffRouting.security.example).toContain("sign-in");
  expect(staffRouting.safety.example).toContain("inappropriate contact");
});
