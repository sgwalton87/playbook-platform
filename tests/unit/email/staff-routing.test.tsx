import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import StaffEmailDirectory from "@/app/admin/email-directory/page";
import { emailDirectory } from "@/lib/email/directory";
import { routingGroups, staffRouting } from "@/lib/email/staffRouting";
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
  expect(screen.getAllByRole("article")).toHaveLength(emailDirectory.length);
  for(const box of emailDirectory){
    expect(screen.getByText(box.address)).toBeTruthy();
    const link=screen.queryByRole("link",{name:box.address});
    if(staffRouting[box.key].group==="Automated senders") expect(link).toBeNull();
    else expect(link?.getAttribute("href")).toBe("mailto:"+box.address);
  }
  expect(screen.getAllByText("Practice scenario")).toHaveLength(emailDirectory.length);
});

it("finds training examples, handles missing terms and restores the full list",()=>{
  render(<StaffEmailDirectory/>);
  const input=screen.getByRole("searchbox");
  fireEvent.change(input,{target:{value:"MENTOR invitation"}});
  expect(screen.getByRole("link",{name:"LOR@playbookseriesinc.org"})).toBeTruthy();
  fireEvent.click(screen.getByText("Practice scenario"));
  expect(screen.getByText(/Keep drafts, letters/)).toBeTruthy();
  fireEvent.change(input,{target:{value:"no_such_inbox"}});
  expect(screen.getByRole("status").textContent).toContain("No match");
  fireEvent.click(screen.getByRole("button",{name:"Clear search"}));
  expect(screen.getAllByRole("article")).toHaveLength(emailDirectory.length);
});
