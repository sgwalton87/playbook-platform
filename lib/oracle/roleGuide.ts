import { LEARNER_ROLES } from "@/lib/auth/learner-authority";
import { isPlatformOperatorRole } from "@/lib/auth/platformOperator";
import { INVITATION_INBOX } from "@/lib/invite-auth";
import { getRoleNavigation } from "@/lib/navigation/roleNavigation";
import { PLAYBOOK_ROLES, requirePlaybookRole } from "@/lib/roles/registry";
import { classifyOracleQuery } from "./OracleClassifier";

type Profile = {
  role: string | null;
  profile_mode: string | null;
  is_active: boolean | null;
  onboarding_completed: boolean | null;
};

// Navigation only. A link never grants permission to read its destination.
export function guideFor(profile: Profile) {
  if (profile.is_active !== true) return null;
  const operator = isPlatformOperatorRole(profile.role);
  const stored = profile.profile_mode ?? profile.role;
  let learner = false;
  if (!operator) {
    if (!stored || profile.onboarding_completed !== true) return null;
    try {
      const role = requirePlaybookRole(stored);
      if (stored !== role || !Object.hasOwn(PLAYBOOK_ROLES, role)) return null;
      learner = LEARNER_ROLES.some(candidate => candidate === role);
    } catch {
      return null;
    }
  }
  const nav = getRoleNavigation(profile.profile_mode, profile.role);
  const home = nav.home;
  const label = operator ? (home === "/founder" ? "Founder" : "Admin") : nav.label;
  return { home, label, learner, operator, paths: nav.items.map(item => item.href) };
}

export type Guide = NonNullable<ReturnType<typeof guideFor>>;

// Keep these paths aligned with RecordStart, SaveMenu and SealPanel.
// Never look up a learner's entries or imply that a signature issued a seal.
type Guidance = {
  answer: string;
  source: {href: string; label: string};
  recordPanel?: "dsr-help" | "dsr-unofficial" | "dsr-seal";
};

function recordInstructions(text: string): Omit<Guidance, "source"> {
  const supportCase = /\b(review requests?|support (cases?|requests?|tickets?)|seal review|review status|dsr review|record review)\b/.test(text)
    || (/\bsupport\b/.test(text) && /\b(requests?|cases?|tickets?)\b/.test(text));
  if (supportCase && !/\b(public|sharing|visibility|audience|signatures?)\b/.test(text)) {
    return { recordPanel: "dsr-help", answer: "Open “Get help with verification” to see your latest review case. If the reply was lost, choose “Check request status” when available before sending anything else. I can’t confirm or cancel a request. A support case does not issue a seal." };
  }
  if (/\b(public|visibility|audience|withdraw|revoke|unpublish|stop sharing|can (see|view|read|access))\b/.test(text)
      || /\bcan\b(?! i\b).*\b(see|view|read|access)\b/.test(text)) {
    return { answer: "Open Public Record preview to check what a signed-out visitor could read. If you have a public link, choose “Withdraw public Record link” to stop access through that link. This won’t recall downloaded copies. I can’t see who has access." };
  }
  if (/\b(missing|not listed|not found|can’t find|can't find|cannot find|community supervisor)\b/.test(text)
      && /\b(supervisors?|entry|entries|assignment)\b/.test(text)) {
    return { recordPanel: "dsr-help", answer: "In your Digital Scholar Record™, open “Get help with verification”. Choose “Send review request” if available, or check the status of an existing request. Closing a support case does not issue a seal." };
  }
  const unofficial = /\b(unofficial|unsealed|without (a |the )?(seal|signature|verification))\b/.test(text);
  const official = /\b(official|seal(?:ed)?|verified|sign|signed|signatures?|supervisors?|verification|verify)\b/.test(text);
  if (unofficial || (!official && /\b(save|download|print|send|email|e-mail|pdf|share|view)\b/.test(text))) {
    return { recordPanel: "dsr-unofficial", answer: "In your Digital Scholar Record™, choose “Send or save an unofficial DSR”. Choose “Open unofficial PDF to send”, review the copy and use Share, or choose “Download PDF” to save it. No signature is needed. Sent copies can’t be recalled." };
  }
  const request = /\b(supervisors?|signatures?|verification|verify|sign)\b/.test(text)
    ? "Choose an entry and use “Check supervisor”. Review the entry and give consent before choosing “Request signature”. "
    : "";
  return { recordPanel: "dsr-seal", answer: "In your Digital Scholar Record™, open “Request a Playbook seal”. " + request +
    "Choose “Check signatures”. A signature alone doesn’t issue a seal. Once Playbook verifies an entry, choose “Seal and open my DSR”. Only verified entries are included. I haven’t verified your entries." };
}

export function findGuidance(guide: Guide, question: string): Guidance {
  const text = question.trim().toLowerCase();
  const type = classifyOracleQuery(text);
  const dashboard = { href: guide.home, label: guide.label };
  const result = (answer: string, href: string, label: string) => ({
    answer, source: guide.paths.includes(href) ? { href, label } : dashboard,
  });
  // A generic verification question is not permission to assume a record request.
  if (/\bsignatures?\b/.test(text) && !/\b(dsr|records?|supervisors?|achievements?|accomplishments?)\b/.test(text)) {
    return { answer: "I can’t verify a signature here. Use the instructions for the specific document or ask about a Digital Scholar Record™.", source: dashboard };
  }
  const record = /\b(dsr|records?|seal(ed)?|signatures?|accomplishments?|achievements?|badges?)\b/.test(text);
  const verification = /\b(verify|verified|verifying|verification)\b/.test(text);
  const safety = /\b(my agreements|safety (receipt|terms|agreement|acceptance)|community safety)\b/.test(text);
  if (safety && !record && !/\b(guardian|parental|contracts?|licen[cs]es?|payments?)\b/.test(text)) {
    if (guide.home === "/admin" || guide.home === "/founder" || !guide.paths.includes("/profile")) {
      return { answer: "Return to your dashboard for the agreement tools available to your role.", source: dashboard };
    }
    return result("Open Profile → My Agreements to read the community safety terms and check for a receipt. " +
      "To sign again, review the version, check the box and choose Accept this version. " +
      "To withdraw, choose Withdraw acceptance, then Confirm withdrawal. " +
      "Your earlier receipt stays on file. This does not change sharing permissions.", "/profile", "Profile");
  }
  if (!record && (/\btrust (score|level|rating|evidence)\b/.test(text) ||
      (/\b(compass|recommendations?)\b/.test(text) && /\b(evidence|trust|score|reasoning)\b/.test(text)))) {
    const explanation = "A measured zero is a score. A missing score means there isn’t enough information. I can’t see or confirm your score.";
    return guide.learner && guide.paths.includes("/compass")
      ? result(explanation + " In Compass, open “Why this recommendation?” to check the evidence.", "/compass", "Compass")
      : { answer: explanation + " Return to your dashboard for the tools available to your role.", source: dashboard };
  }
  if (!record && verification && /\b(account|e-?mail|profile|identity|role|sign[ -]?in)\b/.test(text)) {
    return {
      answer: "I can’t verify your account or check its approval status. Return to your dashboard to review setup. Keep sign-in codes private.",
      source: dashboard,
    };
  }
  if (record) {
    if (!guide.learner) return {
      answer: "For a scholar’s record, ask them to share a copy. Supervisors should use their own invitation to review the assigned entry. I can’t check another person’s status.",
      source: dashboard,
    };
    return {
      ...recordInstructions(text),
      source: { href: "/record", label: "Digital Scholar Record™" },
    };
  }
  // The public profile, public Record link and Feed each have separate controls.
  if (/\bprofile\b/.test(text) && !/\b(feed|posts?|messages?|media kit|stories)\b/.test(text)
      && /\b(public|private|privacy|visibility|publish|unpublish|withdraw|revoke|view|see|hide|sharing|audience)\b/.test(text)) {
    const ownProfile = /\b(my (public |private |scholar )?profile|profile privacy)\b/.test(text);
    if (!ownProfile || !guide.learner || !guide.paths.includes("/profile") || !guide.paths.includes("/explore")) {
      return { source: dashboard, answer: "The account holder manages their own profile visibility. I can’t check or change another person’s settings." };
    }
    return {
      source: { href: "/profile/privacy", label: "Profile privacy" },
      answer: "Open Profile privacy to check current visibility. If it’s unknown, choose “Check again”. To stop showing a public profile, choose “Make profile private” and wait for confirmation. Review the public fields and consent before publishing. Feed posts and public Record links have separate controls. I can’t see or change your settings.",
    };
  }
  // Support invitations use separate recipient and sender tools. Never use a
  // pasted code or a proposed relationship to select an account or build a URL.
  const invitation = /\b(invites?|invited|invitations?)\b/.test(text);
  if (invitation && /\bcourses?\b/.test(text)) {
    return guide.paths.includes("/courses")
      ? result("Open Courses to check available lessons. I can’t verify or accept a course invitation.", "/courses", "Courses")
      : { source: dashboard, answer: "Check with the course organizer. I can’t verify an invitation or confirm enrollment." };
  }
  if (invitation &&
      !/\b(contracts?|courses?|events?|payments?|invoices?|workshops?|groups?|jobs?|scholarships?)\b/.test(text)) {
    const incoming = /\b(inbox|received|got|accept|decline|sent (to )?me|was invited|invited me|waiting for me|invitation code|invite code)\b/.test(text);
    const outgoing = /\b(withdraw|revoke|cancel|resend|remind|reminder|i sent|sent (invites?|invitations?))\b/.test(text);
    if (incoming || outgoing || /\b(invitations|invites|pending invitation)\b/.test(text)) {
      if (guide.operator) return { source: dashboard, answer: "Use the invited personal account to review support invitations. I can’t confirm the recipient." };
      if (incoming === outgoing) return { source: dashboard, answer: "Do you mean an invitation you received or one you sent? Ask about one direction at a time. Keep invitation codes private." };
      if (incoming) return {
        source: { href: INVITATION_INBOX, label: "Invitations waiting for me" },
        answer: "Use the invited email or the account selected in the recruiting directory. Choose “Review invitation”. For an email invitation code, enter all 12 characters there and choose “Find my invitation”. I can’t confirm a match or accept for you. Reviewing grants no record access.",
      };
      if (!guide.learner) return { source: dashboard, answer: "Only the learner who sent a support invitation can manage it. I can’t check its status." };
      return {
        source: { href: "/invitations?view=pending", label: "Pending invitations" },
        answer: "Choose “Draft reminder” to prepare a message yourself. To cancel a pending request, choose “Withdraw invitation”, then “Confirm withdrawal”. Choose “Keep invitation” to leave it unchanged. I can’t check the status or send a reminder.",
      };
    }
  }
  if (/\b(messages?|messaging|inbox)\b/.test(text))
    return result("Open Messages to review conversations. I haven’t read them, and I can’t confirm who may contact you or see a message.", "/messages", "Messages");
  if (/\b(feed|news|posts?|publish)\b/.test(text))
    return guide.paths.includes("/feed")
      ? result("Open Feed and check your sharing permission before posting. I can’t confirm who can see a particular post.", "/feed", "Feed")
      : result("Public news shows stories shared publicly. I can’t confirm who can see a particular post or whether you can publish.", "/news", "Public news");
  // Distinguish the dashboard tour from invitations to the learner's support team.
  const five = /\bstarting (five|5)\b/.test(text);
  const supporters = /\b(support (network|team)|supporters?)\b/.test(text)
    || (/\b(invite|inviting|invitation|add|adding)\b/.test(text) && (five || /\b(mentor|coach|counselor|guardian|parent)s?\b/.test(text)));
  if (supporters) {
    if (guide.learner && guide.paths.includes("/support-network")) {
      return result("Open Your Support Network. Choose “Invite a supporter” or “View pending invitations”. A pending invitation gives no access. I can’t see who has accepted.", "/support-network", "Support Network");
    }
    if (guide.learner && guide.home === "/transition-youth-os") {
      return {answer: "On your dashboard, find Trusted support and choose “Open support network”. A pending invitation gives no access. I can’t check who has accepted.", source: dashboard};
    }
    return {answer: "Check your dashboard for available support tools. Only the learner can invite someone to their support network. I can’t confirm access.", source: dashboard};
  }
  if (five || /\b(five next plays|dashboard tour|preview next play)\b/.test(text)) {
    if (guide.home === "/admin" || guide.home === "/founder") {
      return {answer: "Return to your dashboard for the tools available to your role.", source: dashboard};
    }
    return {answer: "On your dashboard, find “Your next play”. Choose a step to see its tip, or select “Preview next play”. Previewing doesn’t mark a task complete. I can’t check your saved progress.", source: dashboard};
  }
  if (guide.paths.includes("/opportunities") && (type === "opportunities" || /\b(grants?|internships?|jobs?)\b/.test(text)))
    return result("Review the listing’s requirements and deadline before applying. I can’t confirm eligibility or a match.", "/opportunities", "Opportunities");
  if (/\b(compass|recommendations?|next step)\b/.test(text) && guide.paths.includes("/compass"))
    return result("Open Compass to check the evidence behind your next step. I haven’t reviewed your private record.", "/compass", "Compass");
  if (/\b(courses?|classes?|lessons?)\b/.test(text) && guide.paths.includes("/courses"))
    return result("Open Courses to review available lessons. I can’t confirm enrollment or completion.", "/courses", "Courses");
  if (type === "academic" || /\b(grades?|credits?)\b/.test(text)) {
    if (guide.paths.includes("/transcript"))
      return result("Use Transcript to review each course and confirm changes. I haven’t calculated grades or readiness.", "/transcript", "Transcript");
    if (guide.paths.includes("/academic-readiness"))
      return result("Review available planning tools in Academic Readiness. I haven’t checked any student’s grades.", "/academic-readiness", "Academic Readiness");
  }
  if (verification || type === "trust")
    return { answer: "Do you mean account verification, a trust score or a Digital Scholar Record™? Ask about one of these without adding personal details.", source: dashboard };
  return { answer: "I couldn’t match that question to a guide for your role. Try asking about messages or public news.", source: dashboard };
}
