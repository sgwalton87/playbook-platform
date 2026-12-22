import { scholarshipCertificateLabels } from "@/lib/portfolio/ai-foundation";
import { academicNumber } from "./academic-values";
import { classifyCommunityExperience } from "./community";

type EvidenceRow = Record<string, unknown>;

function recordedText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function projectScholarshipEvidence(
  profile: EvidenceRow,
  credentials: EvidenceRow[],
  badges: EvidenceRow[],
  activities: EvidenceRow[],
) {
  const leadership: string[] = [];
  const service: string[] = [];
  for (const activity of activities) {
    const name = recordedText(activity.activity_name);
    if (!name) continue;
    const kind = classifyCommunityExperience(recordedText(activity.activity_type) ?? "");
    if (kind === "leadership") leadership.push(name);
    if (kind === "service" || kind === "volunteer") service.push(name);
  }
  return {
    gradeLevel: recordedText(profile.grade),
    reportedGpa: academicNumber(profile.weighted_gpa)
      ?? academicNumber(profile.gpa)
      ?? academicNumber(profile.unweighted_gpa),
    credentials: scholarshipCertificateLabels(
      credentials.map(row => ({ id: row.id, certificate_name: row.credential_name })),
    ),
    badges: badges.map(row => recordedText(row.badge_name)).filter(name => name !== null),
    leadership,
    service,
  };
}

export type ScholarshipEvidence = ReturnType<typeof projectScholarshipEvidence>;
