import { PORTFOLIO_SHARE_TARGET_USES } from "@/lib/portfolio-sharing";

export const packetSections = ["Education", "Experience", "Leadership", "Projects", "Skills", "Awards", "Athletics"] as const;
export const packetLimits = { name: 120, headline: 200, section: 1600, reflection: 800 };
export type PacketDraft = NonNullable<ReturnType<typeof parsePacketDraft>>;

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function field(value: unknown, max: number, multiline = false): string | null {
  if (typeof value !== "string" || value.length > max) return null;
  const text = value.replaceAll("\r\n", "\n");
  if (/\p{Cc}/u.test(multiline ? text.replaceAll("\n", "") : text)) return null;
  return text.trim();
}

export function parsePacketDraft(input: unknown) {
  if (!record(input) || Object.keys(input).some(key =>
    !["scholarId", "scholarName", "targetUse", "headline", "sections", "goals", "proudMoments"].includes(key)
  )) return null;
  const scholarName = field(input.scholarName, packetLimits.name);
  const headline = field(input.headline, packetLimits.headline);
  const goals = field(input.goals, packetLimits.reflection, true);
  const proudMoments = field(input.proudMoments, packetLimits.reflection, true);
  const targetUse = PORTFOLIO_SHARE_TARGET_USES.find(use => use === input.targetUse);
  if (!scholarName || !targetUse || headline === null || goals === null || proudMoments === null ||
      typeof input.scholarId !== "string" || !input.scholarId || !Array.isArray(input.sections) ||
      !input.sections.length || input.sections.length > packetSections.length) return null;
  const sections: {title: string; text: string}[] = [];
  for (const row of input.sections) {
    if (!record(row) || Object.keys(row).length !== 2) return null;
    const title = packetSections.find(key => key === row.title);
    const text = field(row.text, packetLimits.section, true);
    if (!title || !text || sections.some(item => item.title === title)) return null;
    sections.push({title, text});
  }
  return { scholarId: input.scholarId, scholarName, headline, targetUse, sections, goals, proudMoments };
}
