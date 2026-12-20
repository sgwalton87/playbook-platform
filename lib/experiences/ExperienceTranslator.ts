import type { RawCommunityActivity } from "@/lib/scholar/community";
import type { RawExperienceInput } from "./types";

export function translateActivitiesToExperiences(activities: RawCommunityActivity[] = []): RawExperienceInput[] {
  return activities.map((activity) => ({ ...activity, source: "student_activities" }));
}

export function translateCertificatesToExperiences(certificates: unknown[] = []): RawExperienceInput[] {
  return certificates.flatMap((certificate, index) => {
    if (!certificate || typeof certificate !== "object") return [];
    const item = certificate as Record<string, unknown>;
    // Leave issuance history intact on Record; only project current/legacy claims as experiences.
    if (item.standing != null && item.standing !== "active") return [];
    const title = [item.credential_name, item.certificate_name, item.title, item.name, item.course_slug]
      .find((value): value is string => typeof value === "string" && Boolean(value.trim()));
    return [{
      id: String(item.id || `certificate-${index}`),
      source: "certificates",
      kind: "certification",
      title: title?.trim() || "Certificate",
      issuer: typeof item.issuer === "string" ? item.issuer : null,
      issued_at: typeof item.issued_at === "string" ? item.issued_at : null,
      // Issuance or active standing alone does not prove independent issuer verification.
      verified: false,
    }];
  });
}
