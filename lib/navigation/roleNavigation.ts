import { requirePlaybookRole, type PlaybookRole } from "@/lib/roles/registry";
import { isPlatformOperatorRole } from "@/lib/auth/platformOperator";

export type NavItem = { label: string; href: string; icon: string };
export type RoleNavigation = { home: string; label: string; items: NavItem[]; primaryItems?: NavItem[] };

// Public reading is separate from permission to compose or interact.
const ASK_PLAYBOOK: NavItem = { label: "Ask Playbook", href: "/home", icon: "?" };
const PUBLIC_NEWS: NavItem = { label: "Public news", href: "/news", icon: "▤" };
const SHARED_PROFILE: NavItem = { label: "Profile", href: "/profile", icon: "👤" };
const SHARED_MESSAGES: NavItem = { label: "Messages", href: "/messages", icon: "💬" };
const SHARED_COURSES: NavItem = { label: "Courses", href: "/courses", icon: "🎓" };
const SHARED_OPPORTUNITIES: NavItem = { label: "Opportunities", href: "/opportunities", icon: "🚀" };
const SHARED_EXPLORE: NavItem = { label: "Explore Playbook", href: "/explore", icon: "✦" };

export const ROLE_NAVIGATION: Record<string, RoleNavigation> = {
  scholar: {
    home: "/dashboard", label: "Scholar OS",
    items: [
      { label: "Dashboard", href: "/dashboard", icon: "🏠" },
      { label: "Start Here", href: "/start", icon: "▶️" },
      { label: "Transcript", href: "/transcript", icon: "📄" },
      { label: "Academic Readiness", href: "/academic-readiness", icon: "📚" },
      { label: "Compass", href: "/compass", icon: "🧭" },
      SHARED_OPPORTUNITIES, SHARED_COURSES, SHARED_MESSAGES, SHARED_PROFILE,
    ],
  },
  "scholar-athlete": {
    home: "/scholar-athlete-os", label: "Scholar-Athlete OS",
    items: [
      { label: "Athlete Dashboard", href: "/scholar-athlete-os", icon: "🏆" },
      { label: "Start Here", href: "/start", icon: "▶️" },
      { label: "Transcript", href: "/transcript", icon: "📄" },
      { label: "Academic Readiness", href: "/academic-readiness", icon: "📚" },
      { label: "Compass", href: "/compass", icon: "🧭" },
      SHARED_OPPORTUNITIES, SHARED_COURSES, SHARED_MESSAGES, SHARED_PROFILE,
    ],
  },
  "brand-partner": {
    home: "/brand-partner-os", label: "Brand Partner OS",
    items: [{ label: "Partner Dashboard", href: "/brand-partner-os", icon: "🤝" }, SHARED_OPPORTUNITIES, SHARED_COURSES, SHARED_MESSAGES, SHARED_PROFILE],
  },
  family: {
    home: "/family-os", label: "Family OS",
    items: [{ label: "Family Dashboard", href: "/family-os", icon: "🏠" }, SHARED_OPPORTUNITIES, SHARED_COURSES, SHARED_MESSAGES, SHARED_PROFILE],
  },
  mentor: {
    home: "/mentor-os", label: "Mentor OS",
    items: [{ label: "Mentor Dashboard", href: "/mentor-os", icon: "🧭" }, SHARED_OPPORTUNITIES, SHARED_COURSES, SHARED_MESSAGES, SHARED_PROFILE],
  },
  educator: {
    home: "/educator-os", label: "Educator OS",
    items: [{ label: "Educator Dashboard", href: "/educator-os", icon: "🍎" }, { label: "Academic Readiness", href: "/academic-readiness", icon: "📚" }, SHARED_OPPORTUNITIES, SHARED_COURSES, SHARED_MESSAGES, SHARED_PROFILE],
  },
  "high-school-counselor": {
    home: "/counselor-os", label: "Counselor OS",
    items: [{ label: "Counselor Dashboard", href: "/counselor-os", icon: "◎" }, { label: "Academic Readiness", href: "/academic-readiness", icon: "△" }, SHARED_OPPORTUNITIES, SHARED_COURSES, SHARED_MESSAGES, SHARED_PROFILE],
  },
  coach: {
    home: "/coach-os", label: "Coach OS",
    items: [{ label: "Coach Dashboard", href: "/coach-os", icon: "📋" }, { label: "Academic Readiness", href: "/academic-readiness", icon: "📚" }, SHARED_OPPORTUNITIES, SHARED_COURSES, SHARED_MESSAGES, SHARED_PROFILE],
  },
  "college-coach": {
    home: "/recruiting-os", label: "Recruiting OS",
    items: [{ label: "Recruiting Dashboard", href: "/recruiting-os", icon: "🔎" }, SHARED_OPPORTUNITIES, SHARED_MESSAGES, SHARED_PROFILE],
  },
  "college-admissions": {
    home: "/admissions-os", label: "Admissions OS",
    items: [{ label: "Admissions Dashboard", href: "/admissions-os", icon: "🏛️" }, SHARED_OPPORTUNITIES, SHARED_MESSAGES, SHARED_PROFILE],
  },
  "transition-youth": {
    home: "/transition-youth-os", label: "TAY OS",
    items: [{ label: "TAY Dashboard", href: "/transition-youth-os", icon: "🏠" }, { label: "Start Here", href: "/start", icon: "▶️" }, { label: "Compass", href: "/compass", icon: "🧭" }, SHARED_OPPORTUNITIES, SHARED_COURSES, SHARED_MESSAGES, SHARED_PROFILE],
  },
  employer: {
    home: "/employer-os", label: "Employer OS",
    items: [{ label: "Employer Dashboard", href: "/employer-os", icon: "💼" }, SHARED_OPPORTUNITIES, SHARED_MESSAGES, SHARED_PROFILE],
  },
  district: {
    home: "/district-os", label: "District OS",
    items: [{ label: "District Dashboard", href: "/district-os", icon: "▦" }, { label: "Academic Readiness", href: "/academic-readiness", icon: "△" }, SHARED_OPPORTUNITIES, SHARED_MESSAGES, SHARED_PROFILE],
  },
  "athlete-abroad": {
    home: "/athlete-abroad-os", label: "Athlete Abroad OS",
    items: [{ label: "Global Dashboard", href: "/athlete-abroad-os", icon: "◉" }, { label: "Start Here", href: "/start", icon: "▶" }, { label: "Academic Readiness", href: "/academic-readiness", icon: "△" }, SHARED_OPPORTUNITIES, SHARED_COURSES, SHARED_MESSAGES, SHARED_PROFILE],
  },
  other: {
    home: "/community-partner-os", label: "Community Partner OS",
    items: [{ label: "Partner Dashboard", href: "/community-partner-os", icon: "🏠" }, SHARED_OPPORTUNITIES, SHARED_COURSES, SHARED_MESSAGES, SHARED_PROFILE],
  },
};

export function normalizeNavigationRole(profileMode?: string | null, role?: string | null): PlaybookRole | null {
  try {
    return requirePlaybookRole(profileMode || role);
  } catch {
    return null; // Unrecognized identities never inherit Scholar navigation.
  }
}

const UNRESOLVED_NAVIGATION: RoleNavigation = {
  home: "/start",
  label: "Complete your Playbook setup",
  items: [{ label: "Set up account", href: "/start", icon: "▶️" }, SHARED_PROFILE],
};

export function getRoleNavigation(profileMode?: string | null, role?: string | null, isAdmin = false): RoleNavigation {
  // Operator access comes from the stored platform role, never profile_mode.
  // Keep review reachable from every screen, including Profile and mobile.
  if (isPlatformOperatorRole(role)) {
    return {
      home: role?.trim().toLowerCase() === "founder" ? "/founder" : "/admin",
      label: "Platform Administration",
      items: [
        { label: "Back office", href: "/admin", icon: "◉" },
        { label: "Verification Review", href: "/admin/verification", icon: "✓" },
        { label: "Morning review", href: "/admin/morning-review", icon: "☀" },
        { label: "Mission atlas", href: "/admin/mission-atlas", icon: "◎" },
        { label: "Verification Documents", href: "/admin/verification#brand-verification-documents", icon: "▤" },
        { label: "Founder Dashboard", href: "/founder", icon: "◉" },
        SHARED_MESSAGES, SHARED_PROFILE, SHARED_EXPLORE, PUBLIC_NEWS, ASK_PLAYBOOK,
      ],
    };
  }
  const normalized = normalizeNavigationRole(profileMode, role);
  const navigation = normalized ? ROLE_NAVIGATION[normalized] : UNRESOLVED_NAVIGATION;
  // An independently authorized reviewer retains the primary learner workspace.
  // isAdmin must originate from the protected profile column, never user metadata.
  const operatorItems: NavItem[] = isAdmin ? [
    { label: "Back office", href: "/admin", icon: "◉" },
        { label: "Verification Review", href: "/admin/verification", icon: "✓" },
    { label: "Morning review", href: "/admin/morning-review", icon: "☀" },
    { label: "Mission atlas", href: "/admin/mission-atlas", icon: "◎" },
    { label: "Founder Dashboard", href: "/founder", icon: "◉" },
  ] : [];
  const items = [...navigation.items, ...operatorItems, SHARED_EXPLORE];
  if (!normalized) return { ...navigation, items };
  if (normalized !== "scholar" && normalized !== "scholar-athlete") {
    return { ...navigation, items: [...items, PUBLIC_NEWS, ASK_PLAYBOOK] };
  }

  const primaryItems: NavItem[] = [
    { label: "Home", href: navigation.home, icon: "🏠" },
    { label: "Feed", href: "/feed", icon: "▤" },
    { label: "Network", href: "/scholar-network", icon: "◎" },
    { ...SHARED_MESSAGES, label: "Inbox" },
    SHARED_PROFILE,
  ];
  const primaryPaths = new Set(primaryItems.map(item => item.href));
  const tools = items.filter(item => !primaryPaths.has(item.href));
  tools.push(ASK_PLAYBOOK, { label: "Starting Five", href: "/support-network", icon: "★" });
  return { ...navigation, primaryItems, items: [...primaryItems, ...tools] };
}
