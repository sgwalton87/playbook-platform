import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import RoleJourneyDashboard from "@/components/guided/RoleJourneyDashboard";
import { findGuidance, guideFor } from "@/lib/oracle/roleGuide";
import { PLAYBOOK_ROLES, type PlaybookRole } from "@/lib/roles/registry";
import { guided } from "@/lib/tutorial";

afterEach(() => { cleanup(); sessionStorage.clear(); });
const roles = Object.keys(PLAYBOOK_ROLES) as PlaybookRole[];
const guide = (role: string) => guideFor({role, profile_mode: null, is_active: true, onboarding_completed: true})!;

it.each(roles)("points %s to its own five plays without awarding credit", role => {
  const result = findGuidance(guide(role), "Where are my Starting Five tasks?");
  expect(result.source.href).toBe(PLAYBOOK_ROLES[role].osRoute);
  expect(result.answer).toMatch(/Your next play/);
  expect(result.answer).toMatch(/doesn’t mark/);
  render(<RoleJourneyDashboard role={role} />);
  const steps = () => screen.getAllByRole("button", {name: /^Step \d:/});
  expect(steps()).toHaveLength(5);
  for (const [i, step] of guided[role].entries()) {
    fireEvent.click(steps()[i]);
    expect(screen.getByRole("heading").textContent).toBe(step.title);
    expect(screen.getByLabelText("Coach guidance").textContent).toContain(step.tip);
    if (step.href === PLAYBOOK_ROLES[role].osRoute) {
      expect(screen.queryByRole("link",{name:step.action+" →"})).toBeNull();
      fireEvent.click(screen.getByRole("button",{name:step.action+" →"}));
      expect(screen.queryByLabelText("Your five next plays")).toBeNull();
      const back = screen.getByRole("button",{name:"Return to step "+(i+1)});
      expect(document.activeElement).toBe(back);
      fireEvent.click(back);
      expect(document.activeElement).toBe(screen.getByRole("button",{name:step.action+" →"}));
      expect(screen.getByRole("heading").textContent).toBe(step.title);
    } else {
      expect(screen.getByRole("link",{name:step.action+" →"}).getAttribute("href")).toBe(step.href);
    }
  }
});

it.each([...roles, "admin", "founder"])("separates support invitations, review status and mentor opportunities for %s", role => {
  const g = guide(role);
  const direct = role==="scholar" || role==="scholar-athlete";
  for(const q of ["How do I invite my mentor?", "Where is my support network?", "Add a coach to my Starting Five"]) {
    const answer = findGuidance(g,q);
    expect(answer.source.href).toBe(direct?"/support-network":g.home);
    if(direct) expect(answer.answer).toContain("Invite a supporter");
    if(!g.learner) expect(answer.answer).not.toContain("Invite a supporter");
  }
  for(const q of ["What is the status of my DSR review?", "Check my DSR review request status","Did Support receive my DSR request?", "Withdraw my DSR review request"]) {
    const answer = findGuidance(g,q);
    expect(answer.source.href).toBe(g.learner?"/record":g.home);
    expect(answer.recordPanel).toBe(g.learner?"dsr-help":undefined);
    if(g.learner) expect(answer.answer).toContain("Check request status");
    expect(answer.answer).not.toMatch(/Withdraw public|Request signature|Send review request/);
  }
  expect(findGuidance(g,"Find a mentor opportunity").source.href).toBe(g.paths.includes("/opportunities")?"/opportunities":g.home);
  expect(findGuidance(g,"Message my mentor").source.href).toBe("/messages");
});

it("does not grant a missing route or confuse private request status with public access",()=>{
  const g=guide("scholar");
  expect(findGuidance({...g,paths:[]},"Invite my mentor").source.href).toBe(g.home);
  expect(findGuidance(g,"Withdraw my public DSR link").answer).toContain("Withdraw public Record link");
  expect(findGuidance(g,"Check my DSR signature request").recordPanel).toBe("dsr-seal");
  expect(findGuidance(g,"How do I invite a mentor to my support network?").answer).toContain("pending");
  for(const role of ["founder","admin"])
    expect(findGuidance(guide(role),"Starting Five tasks").answer).not.toContain("Your next play");
});
