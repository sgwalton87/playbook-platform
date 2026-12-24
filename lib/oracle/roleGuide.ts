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
  if (/\b(dsr|seal(ed)?|signature|verify|verification|accomplishments?|badges?)\b/.test(text)
      || type === "records" || type === "trust") {
    if (!guide.learner) return {
      answer: "For a scholar’s record, ask them to share a copy. Supervisors should use their own invitation to review the assigned entry. I can’t check another person’s status.",
      source: dashboard,
    };
    return {
      answer: "In your Digital Scholar Record™, choose “Request a Playbook seal” and check signatures. Playbook checks each signed entry before it can be sealed. You can send an unofficial PDF now. I haven’t verified your entries.",
      source: { href: "/record", label: "Digital Scholar Record™" },
    };
  }
  if (guide.paths.includes("/opportunities") && (type === "opportunities" || /\b(grants?|internships?|jobs?)\b/.test(text)))
    return result("Review the listing’s requirements and deadline before applying. I can’t confirm eligibility or a match.", "/opportunities", "Opportunities");
  if (/\b(feed|news|post|publish)\b/.test(text))
    return guide.paths.includes("/feed")
      ? result("Open Feed and check your sharing permission before posting. I can’t confirm who can see a particular post.", "/feed", "Feed")
      : result("Public news shows stories shared publicly. Reading news does not grant posting access.", "/news", "Public news");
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
  if (/\b(messages?|inbox)\b/.test(text))
    return result("Open your inbox to review conversations. I haven’t read any messages.", "/messages", "Messages");
  return { answer: "I couldn’t match that question to a guide for your role. Try asking about messages or public news.", source: dashboard };
}
