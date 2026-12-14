import type { CommunityExperience, ScholarCommunityRecord } from "./community";
import type { ExperienceCollection } from "../experiences";
import type { CanonicalAIProfile } from "../portfolio/ai-foundation";

export type AcademicAssessment = { total?: string | null; composite?: string | null; evidence: LegacyValue[] };

export interface CanonicalAgProgress {
  subject: string;
  name: string;
  yearsCompleted: number | null;
  yearsRequired: number;
  inProgress: boolean;
  coursesTaken: string[];
  currentCourse: string | null;
  met: boolean | null;
  updatedAt: string | null;
}

export interface CanonicalCourse {
  id: string;
  name: string | null;
  subject: string | null;
  grade: string | null;
  credits: number | null;
  term: string | null;
  schoolYear: string | null;
  level: string | null;
  status: string | null;
}

export interface ScholarRecordInput {
  profile?: LegacyValue;
  rawProfile?: LegacyValue;
  certificates?: LegacyValue[];
  badges?: LegacyValue[];
  activities?: LegacyValue[];
  posts?: LegacyValue[];
  agProgress?: LegacyValue[];
  ag_progress?: LegacyValue[];
  courses?: LegacyValue[];
  courseHistory?: LegacyValue[];
  currentCourses?: LegacyValue[];
  semesterHistory?: LegacyValue[];
  transcriptMetadata?: { source?: string; importedAt?: string | null; verified?: boolean };
  academicSummary?: { creditsEarned?: number };
  ap?: LegacyValue[];
  ib?: LegacyValue[];
  dualEnrollment?: LegacyValue[];
  academicHonors?: LegacyValue[];
}

export interface ScholarRecord {
  schemaVersion: 1;
  sources: ReturnType<typeof import("./source-record").sourceRecord>;
  sourceCourses: { sourceId: string | null; name: string | null; credits: number | null }[];
  id: string;
  rawProfile: LegacyValue;
  identity: {
    username?: string;
    role?: string;
    fullName: string;
    firstName?: string | null;
    lastName?: string | null;
    avatarUrl?: string | null;
    bio?: string | null;
    school?: string | null;
    grade?: string | null;
    graduationYear?: string | null;
  };
  academics: {
    school?: string | null;
    grade?: string | null;
    currentGradeLevel?: string | null;
    graduationYear?: string | null;
    gpa?: string | null;
    weightedGpa?: string | null;
    unweightedGpa?: string | null;
    classRank?: string | null;
    creditsEarned: number | null;
    dreamSchool?: string | null;
    intendedMajor?: string | null;
    sat: AcademicAssessment;
    act: AcademicAssessment;
    ap: LegacyValue[];
    ib: LegacyValue[];
    dualEnrollment: LegacyValue[];
    academicHonors: LegacyValue[];
    agProgress: CanonicalAgProgress[];
    agSummary: { subjectsMet: number; subjectCount: number; totalCompleted: number | null; totalRequired: number; percent: number | null; subjectsReported: number };
    currentCourses: CanonicalCourse[];
    courseHistory: CanonicalCourse[];
    semesterHistory: LegacyValue[];
    transcriptMetadata: { source: string; importedAt: string | null; lastUpdatedAt?: string | null; verified: boolean };
  };
  career: { idealProfession?: string | null; desiredSalaryRange?: string | null };
  community: ScholarCommunityRecord;
  experiences: ExperienceCollection;
  achievements: { total: number; certificates: LegacyValue[]; badges: LegacyValue[]; activities: CommunityExperience[]; posts: LegacyValue[] };
  service: { volunteerHours: number; activities: CommunityExperience[] };
  leadership: {
    badges: LegacyValue[];
    activities: CommunityExperience[];
    leadershipPositions: CommunityExperience[];
    leadershipScore: number;
  };
  readiness: { portfolioCompletion: number; opportunityReadiness: number };
  ai: {
    academicSummary: unknown;
    collegeRecommendations: unknown;
    transcriptAnalysis: unknown;
    scholarshipEligibility: unknown;
    academicCoaching: unknown;
    progressForecasting: unknown;
    canonicalProfile: CanonicalAIProfile;
    resume: CanonicalAIProfile["resume"];
    scholarship: CanonicalAIProfile["scholarship"];
    recruiting: CanonicalAIProfile["recruiting"];
    studentSnapshot: CanonicalAIProfile["studentSnapshot"];
  };
}

export interface ProfileAcademicForm {
  school: string;
  grade: string;
  gradYear: string;
  weightedGpa: string;
  unweightedGpa: string;
  satScore: string;
  actScore: string;
  intendedMajor: string;
  dreamSchool: string;
}
