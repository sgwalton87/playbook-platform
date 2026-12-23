import type { PlaybookRole } from "@/lib/roles/registry";

type Step = { title: string; subtitle: string; href: string; action: string; tip: string };
const step = (title: string, subtitle: string, href: string, action: string, tip: string): Step => ({title,subtitle,href,action,tip});
const identity = step("Make this space yours","Confirm the profile you already started.","/profile","Review my profile","Your saved onboarding answers belong here. Change only what needs updating.");
const communications = step("Stay in the conversation","Find authorized people and messages.","/messages","Open messaging","Messages are governed by your verified connections and permissions.");
const opportunities = step("Find your next opportunity","Explore verified opportunities that fit your goals.","/opportunities","Explore opportunities","An opportunity is not an offer. Check eligibility and source information.");
const invitation = step("Build your starting five","Bring trusted supporters into your circle.","/invitations","Invite my supporters","Choose the exact email and relationship. Access begins only after acceptance and verification.");
export const guided: Record<PlaybookRole, [Step,Step,Step,Step,Step]> = {
  scholar:[identity,step("Plan your academic future","See where you stand.","/academic-readiness","Review readiness","Begin with the evidence you already have."),step("Tell your story","Bring together your verified record.","/transcript","View transcript","Keep your record accurate."),invitation,opportunities],
  "scholar-athlete":[identity,step("Own your academic game plan","Know your eligibility.","/academic-readiness","See readiness","Strong academics support your playing future."),step("Show your athletic story","Prepare real highlights and evidence.","/recruiting/profile","Build athlete profile","Only share verified achievements."),invitation,opportunities],
  "transition-youth":[identity,step("Choose your next move","Discover strengths and direction.","/compass","Open compass","There is no single correct path."),invitation,opportunities,communications],
  family:[identity,step("Connect with your scholar","Find and accept an invitation sent to your account.","/invitations/received","Review invitations","A scholar must invite your exact email. Family access stays restricted until confirmed."),step("Keep the next deadline in sight","Support approved planning tasks.","/notifications","Review updates","Access is limited to your certified relationship."),communications,opportunities],
  mentor:[identity,step("Complete your mentor validation","Get permission to support.","/mentor-os","Check validation","An invitation alone never grants a mentor access."),step("Listen before you coach","Understand approved support goals.","/notifications","View updates","Only use the scholar information you're authorized to see."),communications,opportunities],
  educator:[identity,step("Establish educator authority","Complete professional verification.","/educator-os","Review verification","Verified roles protect student records."),step("Support academic evidence","Review permitted academic tasks.","/academic-readiness","Open readiness","Only certify evidence you can verify."),communications,opportunities],
  "high-school-counselor":[identity,step("Confirm counselor credentials","Establish verified scope.","/counselor-os","Review access","Approval comes before student-level access."),step("Guide academic planning","Review evidence and milestones.","/academic-readiness","Open readiness","Your guidance should stay grounded in verified records."),communications,opportunities],
  coach:[identity,step("Verify your coaching role","Establish coach credentials.","/coach-os","Review verification","A coach relationship requires approval."),step("Build the development plan","Focus on permitted student support.","/coach-os","Open coaching OS","Progress is earned, not assumed."),communications,opportunities],
  "college-coach":[identity,step("Establish recruiting authority","Complete your recruiting profile.","/recruiting-os","Open recruiting OS","Verified recruiting identity protects student privacy."),step("Review appropriate opportunities","Work within recruiting policies.","/opportunities","Browse opportunities","Do not imply offers or athlete interest."),communications,step("Track your follow-through","Keep notifications current.","/notifications","Review updates","Maintain a clear record of next actions.")],
  "college-admissions":[identity,step("Verify admissions authority","Confirm institutional scope.","/admissions-os","Open admissions OS","Admissions authority is separate from recruiting."),step("Review permitted pathways","Explore verified applications.","/opportunities","Review opportunities","Do not imply admission decisions."),communications,step("Stay on top of updates","Check approved tasks.","/notifications","Review updates","Protect applicant privacy.")],
  "brand-partner":[identity,step("Establish brand credibility","Complete partnership and compliance review.","/brand-partner-os","Review my partnership","Campaign and compliance scope must be approved."),step("Understand collaboration opportunities","Explore verified pathways.","/opportunities","View opportunities","An invitation does not automatically authorize data."),communications,step("Plan the next collaboration","Check approvals and next steps.","/notifications","Review updates","Obtain consent before using likeness or content.")],
  employer:[identity,step("Verify workforce role","Confirm organization and scope.","/employer-os","Open employer OS","Verified scope comes before candidate access."),opportunities,communications,step("Manage next actions","Keep response obligations clear.","/notifications","Review updates","Respect applicant privacy.")],
  district:[identity,step("Verify institutional scope","Establish district authority.","/district-os","Review district OS","Governed access must match your responsibility."),step("Look at academic readiness","Review appropriate indicators.","/academic-readiness","Open readiness","Avoid assuming aggregate trends identify individuals."),communications,step("Review upcoming priorities","Keep attention items visible.","/notifications","Review updates","Maintain documented approvals.")],
  "athlete-abroad":[identity,step("Prepare your global pathway","Explore international readiness.","/athlete-abroad-os","Open global OS","Understand academic and eligibility requirements."),step("Build supporting evidence","Keep your athletic story accurate.","/recruiting/profile","Review athlete profile","Use verified achievements."),opportunities,communications],
  other:[identity,step("Establish community partnership","Confirm the scope of support.","/community-partner-os","Review partnership OS","An invitation is not permission to access records."),opportunities,communications,step("Plan community action","Track next steps.","/notifications","Review updates","Coordinate within your approved scope.")],
};


// Review markers describe the tour only. They confer no role, agreement or task completion.
export function getFirstLoginTutorial(role: PlaybookRole) {
  return guided[role].map((step, index) => ({
    ...step, id: `orientation:v1:${role}:${index}:${step.href}`,
  }));
}

export function reviewedSteps(role: PlaybookRole, saved: unknown) {
  const ids = new Set(Array.isArray(saved) ? saved : []);
  return getFirstLoginTutorial(role).map(step => step.id).filter(id => ids.has(id));
}

export function getTutorialProgress(role: PlaybookRole, saved: unknown) {
  return Math.round(100 * reviewedSteps(role, saved).length / guided[role].length);
}
