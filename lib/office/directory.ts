export const workspaces = [
  ["Reviews", "Verification center", "Review Brand Partner, community, school and college applications.", "/admin/verification"],
  ["Reviews", "Brand documents", "Inspect uploaded verification evidence and document history.", "/admin/verification#brand-verification-documents"],
  ["Reviews", "Moderation", "Respond to reported content.", "/admin/moderation"],
  ["Programs", "Event operations", "Manage events, check-in and replays.", "/admin/events"],
  ["Programs", "Marketplace", "Review opportunities and listings.", "/admin/opportunities"],
  ["Programs", "Course library", "Browse available courses.", "/courses"],
  ["Operations", "Founder dashboard", "Open founder tools and the team directory.", "/founder"],
  ["Operations", "Studio", "Explore platform tools and invitations.", "/studio"],
  ["Operations", "Release checks", "Inspect release readiness and QA evidence.", "/studio/release"],
] as const;

export function findWorkspaces(query: string) {
  const words = query.toLowerCase().trim().split(/\s+/);
  return workspaces.filter(([group, title, detail]) => {
    const text = [group, title, detail].join(" ").toLowerCase();
    return words.every(word => text.includes(word));
  });
}
