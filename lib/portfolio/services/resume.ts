import type { Portfolio } from "../types";
import { buildResumeFromScholarData, buildScholarApplicationData } from "@/lib/scholar-data";

export function generateResumeDraft(portfolio: Portfolio) {
  const data = buildResumeFromScholarData(buildScholarApplicationData({profile:{
    full_name:portfolio?.identity?.fullName,headline:portfolio?.career?.idealProfession,
    school:portfolio?.identity?.school,
  }}));
  return {
    name:data.name,
    headline:data.headline,
    education:data.sections.education[0] ?? "",
    skills:Array.isArray(portfolio?.pillars) ? portfolio.pillars.filter(skill=>typeof skill==="string") : [],
  };
}
