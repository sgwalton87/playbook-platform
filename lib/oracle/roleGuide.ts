import { LEARNER_ROLES } from "@/lib/auth/learner-authority";
import { isPlatformOperatorRole } from "@/lib/auth/platformOperator";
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
  return { home, label, learner, paths: nav.items.map(item => item.href) };
}

export type Guide = NonNullable<ReturnType<typeof guideFor>>;

export function findGuidance(guide: Guide, question: string) {
  const text = question.trim().toLowerCase();
  const type = classifyOracleQuery(text);
  const dashboard = { href: guide.home, label: guide.label };
  const result = (answer: string, href: string, label: string) => ({
    answer, source: guide.paths.includes(href) ? { href, label } : dashboard,
  });
  // A generic verification question is not permission to assume a record request.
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
    if (/\b(public|visibility|audience|withdraw|revoke|unpublish|stop sharing|can (see|view|read|access))\b/.test(text)
        || /\bcan\b.*\b(see|view|read|access)\b/.test(text)) {
      return {
        answer: "Open Public Record preview to check what a signed-out visitor could read. If you have a public link, choose “Withdraw public Record link” to stop access through that link. This won’t recall downloaded copies. I can’t see who has access.",
        source: { href: "/record", label: "Digital Scholar Record™" },
      };
    }
    return {
      answer: "In your Digital Scholar Record™, choose “Request a Playbook seal” and check signatures. Playbook checks each signed entry before it can be sealed. You can send an unofficial PDF now. I haven’t verified your entries.",
      source: { href: "/record", label: "Digital Scholar Record™" },
    };
  }
  if (/\b(messages?|messaging|inbox)\b/.test(text))
    return result("Open Messages to review conversations. I haven’t read them, and I can’t confirm who may contact you or see a message.", "/messages", "Messages");
  if (/\b(feed|news|posts?|publish)\b/.test(text))
    return guide.paths.includes("/feed")
      ? result("Open Feed and check your sharing permission before posting. I can’t confirm who can see a particular post.", "/feed", "Feed")
      : result("Public news shows stories shared publicly. I can’t confirm who can see a particular post or whether you can publish.", "/news", "Public news");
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
