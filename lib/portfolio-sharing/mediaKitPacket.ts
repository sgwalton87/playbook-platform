const sections = new Set([
  "include_bio", "include_profile_media", "include_social_links", "include_brand_interests",
  "include_athlete_profile", "include_highlight_film", "include_media_summary",
]);

export function isMediaKitPacket(value: unknown): value is Record<string, boolean> {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.entries(value).every(([key, selected]) => sections.has(key) && typeof selected === "boolean") &&
    Object.values(value).includes(true);
}
