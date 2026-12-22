import { emailDirectory } from "./directory";

// Staff contacts are distinct from the application's configured sender identities.
const teamContacts = [
  {
    key: "admissions", address: "admissions@playbookseriesinc.org",
    label: "College admissions",
    purpose: "College and university admissions questions, application requirements and deadlines.",
    usage: "Confirm the institution and program before discussing requirements.",
  },
  {
    key: "alerts", address: "alerts@playbookseriesinc.org",
    label: "Time-sensitive alerts",
    purpose: "Urgent service notices and time-sensitive platform updates.",
    usage: "Reserve for authorized alerts. Use notifications for routine reminders.",
  },
  {
    key: "athletes", address: "athletes@playbookseriesinc.org",
    label: "Athlete support",
    purpose: "Athlete participation, program access and sport-specific questions.",
    usage: "Use for athletes and Scholar-Athletes seeking program guidance.",
  },
  {
    key: "billing", address: "billing@playbookseriesinc.org",
    label: "Billing help",
    purpose: "Invoice questions, receipts, charges and payment discrepancies.",
    usage: "Use for individual billing cases. Keep payment card and bank details out of email.",
  },
  {
    key: "coaches", address: "coaches@playbookseriesinc.org",
    label: "Coach services",
    purpose: "Coach onboarding guidance, team coordination and coach resources.",
    usage: "Use for coaching staff and their program questions.",
  },
  {
    key: "counselors", address: "counselors@playbookseriesinc.org",
    label: "Counselor services",
    purpose: "School counseling, advising resources and referral coordination.",
    usage: "Use for counselor-led support. Protect individual student records.",
  },
  {
    key: "demos", address: "demos@playbookseriesinc.org",
    label: "Demonstrations",
    purpose: "Product walkthroughs, preview scheduling and demonstration logistics.",
    usage: "Use fictional demonstration data. Never use a live Scholar account to demonstrate a feature.",
  },
  {
    key: "districts", address: "districts@playbookseriesinc.org",
    label: "District coordination",
    purpose: "Districtwide implementation, multi-school planning and district contacts.",
    usage: "Use for work spanning a district or multiple campuses.",
  },
  {
    key: "educators", address: "educators@playbookseriesinc.org",
    label: "Educator resources",
    purpose: "Classroom materials, educator training and teaching support.",
    usage: "Use for individual teachers and facilitators.",
  },
  {
    key: "employers", address: "employers@playbookseriesinc.org",
    label: "Employer programs",
    purpose: "Workforce partnerships, internships, job opportunities and employer participation.",
    usage: "Use for organizations offering work-based opportunities.",
  },
  {
    key: "finance", address: "finance@playbookseriesinc.org",
    label: "Finance operations",
    purpose: "Internal accounting, budget coordination, reconciliation and financial reporting.",
    usage: "Limit to authorized business. A mailbox cannot authorize a payment or enable app finance features.",
  },
  {
    key: "mentors", address: "mentors@playbookseriesinc.org",
    label: "Mentor services",
    purpose: "Mentoring program participation, guidance and relationship questions.",
    usage: "Check authorization in the app before discussing a mentoring relationship.",
  },
  {
    key: "operations", address: "operations@playbookseriesinc.org",
    label: "Program operations",
    purpose: "Scheduling, logistics, cross-team coordination and internal process questions.",
    usage: "Use for operational ownership and handoffs across teams.",
  },
  {
    key: "partnerships", address: "partnerships@playbookseriesinc.org",
    label: "Community partnerships",
    purpose: "Community collaborations, nonprofit relationships and joint programs.",
    usage: "Use for collaboration outside a brand or sponsorship campaign.",
  },
  {
    key: "people", address: "people@playbookseriesinc.org",
    label: "Staff and people operations",
    purpose: "Staff onboarding, internal training and personnel process questions.",
    usage: "Use for workforce matters. Keep confidential personnel material in the approved private system.",
  },
  {
    key: "press", address: "press@playbookseriesinc.org",
    label: "Press and media",
    purpose: "Interview requests, press inquiries and public statements.",
    usage: "Route to the communications lead before commenting externally.",
  },
  {
    key: "privacy", address: "privacy@playbookseriesinc.org",
    label: "Privacy requests",
    purpose: "Formal access, correction, consent and deletion requests and privacy case follow-up.",
    usage: "Use the private case process to verify identity and authority. Avoid forwarding personal records.",
  },
  {
    key: "recruiters", address: "recruiters@playbookseriesinc.org",
    label: "Recruiter inquiries",
    purpose: "Recruiter participation, outreach questions and recruitment process guidance.",
    usage: "Require authorized access and consent before any introduction.",
  },
  {
    key: "safety", address: "safety@playbookseriesinc.org",
    label: "Participant safety",
    purpose: "Harassment, unsafe interactions, safeguarding and participant welfare reports.",
    usage: "Use the safeguarding process. For immediate danger, contact local emergency services without waiting for email.",
  },
  {
    key: "sales", address: "sales@playbookseriesinc.org",
    label: "Sales inquiries",
    purpose: "Pricing, service options, proposals and prospective customer questions.",
    usage: "Use for commercial questions. Avoid promising unapproved terms.",
  },
  {
    key: "scholars", address: "scholars@playbookseriesinc.org",
    label: "Scholar services",
    purpose: "Learner questions about programs, resources, participation and next steps.",
    usage: "Use for general Scholar guidance and navigation.",
  },
  {
    key: "scholarships", address: "scholarships@playbookseriesinc.org",
    label: "Scholarship guidance",
    purpose: "Scholarship listings, application steps, deadlines and award questions.",
    usage: "Confirm details with the sponsor. Never promise eligibility or an award.",
  },
  {
    key: "schools", address: "schools@playbookseriesinc.org",
    label: "School coordination",
    purpose: "Individual campus enrollment, school partnerships and site implementation.",
    usage: "Use for one school, with districts handling districtwide coordination.",
  },
  {
    key: "security", address: "security@playbookseriesinc.org",
    label: "Account and platform security",
    purpose: "Suspected account compromise, phishing, unauthorized access and technical security reports.",
    usage: "Use the security incident process. Never collect passwords, recovery tokens or verification codes.",
  },
  {
    key: "connect", address: "connect@playbookseriesinc.org",
    label: "Public privacy contact",
    purpose: "Monitored privacy contact listed in the app’s privacy policy.",
    usage: "Acknowledge the question and route formal privacy work through the private case process.",
  },
] as const;

export const staffDirectory = [...emailDirectory, ...teamContacts] as const;
export const routingGroups = ["First contact","Account help","Scholar & family services","Schools & education","Mentors & athletics","Partnerships & outreach","Operations & finance","Safety, privacy & security","Automated senders","Named contacts"] as const;

type Routing = {
  group: typeof routingGroups[number];
  example: string;
  action: string;
};

export const staffRouting = {
  founder: {
    group: "Named contacts",
    example: "A partner needs a decision from the founder.",
    action: "Summarize the decision, deadline and case reference. Keep routine follow-up in the team inbox.",
  },
  leadership: {
    group: "Named contacts",
    example: "A message is addressed specifically to V. Ycoy-Walton.",
    action: "Check the named recipient. Confirm who can approve a request before promising a decision.",
  },
  noreply: {
    group: "Automated senders",
    example: "An account confirmation has no reply channel.",
    action: "Use the approved system template. Show support@playbookseriesinc.org for help. Staff should never reply here.",
  },
  recommendations: {
    group: "Scholar & family services",
    example: "A mentor cannot open a letter invitation.",
    action: "Send technical problems to support. Keep drafts, letters and private invitation links in the app.",
  },
  hello: {
    group: "First contact",
    example: "A visitor asks how to bring Playbook to their organization.",
    action: "Clarify the request. Route sponsorships to brandpartners, family questions to Parents and access problems to support.",
  },
  brandpartners: {
    group: "Partnerships & outreach",
    example: "A business wants to sponsor a workshop.",
    action: "Coordinate the opportunity here. Route verification to onboarding and keep documents in the private review workflow.",
  },
  parents: {
    group: "Scholar & family services",
    example: "A guardian asks how to join a Scholar’s support network.",
    action: "Explain how invitations work. Verify the relationship and consent in the app before discussing a Scholar’s information.",
  },
  support: {
    group: "Account help",
    example: "A user cannot sign in after receiving an invitation.",
    action: "Use a case reference and a redacted error. Never request a password, recovery link or one-time code. Escalate verification questions to onboarding.",
  },
  onboarding: {
    group: "Account help",
    example: "An organization asks about a pending verification review.",
    action: "Check the verification dashboard and use the case reference. The 72-hour review target is an estimate. Keep attachments in the private workflow.",
  },
  notifications: {
    group: "Automated senders",
    example: "A scheduled reminder or status change needs to reach a user.",
    action: "Use the approved notification workflow. Route questions to support or the responsible program team. Do not use this sender for personal replies.",
  },
  admissions: {
    group: "Schools & education",
    example: "A Scholar asks what a college needs with an application.",
    action: "Point to the institution’s official instructions. Route recommendation questions to LOR and award questions to scholarships.",
  },
  alerts: {
    group: "Automated senders",
    example: "A service interruption affects a scheduled workshop.",
    action: "Confirm the incident with operations. Use the approved alert process and give readers a support contact.",
  },
  athletes: {
    group: "Scholar & family services",
    example: "An athlete wants to join a sports program.",
    action: "Clarify the sport and program. Route coaching questions to coaches and recruitment inquiries to recruiters.",
  },
  billing: {
    group: "Operations & finance",
    example: "A partner asks for a corrected invoice.",
    action: "Use the invoice reference and verify the requester. Send internal reconciliation questions to finance.",
  },
  coaches: {
    group: "Mentors & athletics",
    example: "A coach wants to bring a team into a workshop.",
    action: "Confirm program and team needs. Send verification to onboarding and individual athlete questions to athletes.",
  },
  counselors: {
    group: "Schools & education",
    example: "A counselor asks about a referral pathway.",
    action: "Share the program process. Keep individual records in the authorized workflow.",
  },
  demos: {
    group: "Partnerships & outreach",
    example: "A district requests a product tour.",
    action: "Confirm the audience and schedule. Route implementation to districts and pricing questions to sales.",
  },
  districts: {
    group: "Schools & education",
    example: "A district wants to launch at five schools.",
    action: "Identify the district lead and sites. Route single-campus coordination to schools.",
  },
  educators: {
    group: "Schools & education",
    example: "A teacher asks for a lesson or workshop guide.",
    action: "Confirm the audience and learning goal. Send account access issues to support.",
  },
  employers: {
    group: "Partnerships & outreach",
    example: "A company would like to offer internships.",
    action: "Confirm the program and point of contact. Route verification to onboarding and candidate outreach to recruiters.",
  },
  finance: {
    group: "Operations & finance",
    example: "Staff need to reconcile a program expense.",
    action: "Use the approved finance process with a reference number. Route customer invoice questions to billing.",
  },
  mentors: {
    group: "Mentors & athletics",
    example: "A mentor wants to update availability.",
    action: "Share the mentor workflow. Send letter requests to LOR and access problems to support.",
  },
  operations: {
    group: "Operations & finance",
    example: "Two workshops have conflicting schedules.",
    action: "Identify the affected programs, decision owner and deadline. Escalate only decisions requiring executive action.",
  },
  partnerships: {
    group: "Partnerships & outreach",
    example: "A nonprofit wants to co-host a community event.",
    action: "Clarify partner goals. Route sponsorships to brandpartners and delivery logistics to operations.",
  },
  people: {
    group: "Operations & finance",
    example: "A new team member needs orientation.",
    action: "Share the training location and request access through the authorized process. Never share another person’s login.",
  },
  press: {
    group: "Partnerships & outreach",
    example: "A reporter requests a Scholar interview.",
    action: "Record the deadline and topic. Do not disclose identifying details or promise an interview.",
  },
  privacy: {
    group: "Safety, privacy & security",
    example: "A parent requests deletion of a Scholar’s information.",
    action: "Record the case reference. Confirm authority and retention requirements before making any commitment.",
  },
  recruiters: {
    group: "Mentors & athletics",
    example: "A recruiter asks for a list of eligible Scholars.",
    action: "Explain the authorized process. Do not send rosters or personal contact details by email.",
  },
  safety: {
    group: "Safety, privacy & security",
    example: "A Scholar reports inappropriate contact.",
    action: "Escalate promptly through the safety process using a case reference. Involve security for possible account compromise.",
  },
  sales: {
    group: "Partnerships & outreach",
    example: "An organization requests a quote for several sites.",
    action: "Clarify scope and timing. Send product walkthroughs to demos and existing invoice issues to billing.",
  },
  scholars: {
    group: "Scholar & family services",
    example: "A Scholar wants help choosing a workshop.",
    action: "Identify the program goal. Route award questions to scholarships and sign-in issues to support.",
  },
  scholarships: {
    group: "Scholar & family services",
    example: "A listing appears to charge a suspicious fee.",
    action: "Record the listing reference. Escalate possible fraud to safety and suspicious sign-in links to security.",
  },
  schools: {
    group: "Schools & education",
    example: "A principal asks to arrange a campus launch.",
    action: "Confirm the school and lead. Route classroom materials to educators and cross-campus requests to districts.",
  },
  security: {
    group: "Safety, privacy & security",
    example: "A user reports a sign-in they do not recognize.",
    action: "Use the case reference, time and redacted error. Notify privacy if personal information may be involved.",
  },
  connect: {
    group: "Safety, privacy & security",
    example: "A visitor asks what information Playbook collects.",
    action: "Point to the published privacy policy. Route formal access or deletion requests to privacy.",
  },
} as const satisfies Record<typeof staffDirectory[number]["key"], Routing>;
