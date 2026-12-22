import type { PlaybookEmailType } from "./directory";

export const routingGroups = ["First contact","Account help","Program teams","Direct correspondence","Automated senders"] as const;

type Routing = {
  group: typeof routingGroups[number];
  example: string;
  action: string;
};

export const staffRouting = {
  founder: {
    group: "Direct correspondence",
    example: "A partner needs a decision from the founder.",
    action: "Summarize the decision, deadline and case reference. Keep routine follow-up in the team inbox.",
  },
  leadership: {
    group: "Direct correspondence",
    example: "A message is addressed specifically to V. Ycoy-Walton.",
    action: "Check the named recipient. Confirm who can approve a request before promising a decision.",
  },
  noreply: {
    group: "Automated senders",
    example: "An account confirmation has no reply channel.",
    action: "Use the approved system template. Show support@playbookseriesinc.org for help. Staff should never reply here.",
  },
  recommendations: {
    group: "Program teams",
    example: "A mentor cannot open a letter invitation.",
    action: "Send technical problems to support. Keep drafts, letters and private invitation links in the app.",
  },
  hello: {
    group: "First contact",
    example: "A visitor asks how to bring Playbook to their organization.",
    action: "Clarify the request. Route sponsorships to brandpartners, family questions to Parents and access problems to support.",
  },
  brandpartners: {
    group: "Program teams",
    example: "A business wants to sponsor a workshop.",
    action: "Coordinate the opportunity here. Route verification to onboarding and keep documents in the private review workflow.",
  },
  parents: {
    group: "Program teams",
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
} as const satisfies Record<PlaybookEmailType, Routing>;
