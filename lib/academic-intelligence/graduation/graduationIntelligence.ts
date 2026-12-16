import {courseCredits} from "../../scholar/academic-values";
import type { AcademicCourse } from "../types";

export function analyzeGraduationProgress(courses: AcademicCourse[]) {
  const creditsEarned = courseCredits(courses.filter(course => course.completed));

  const requiredCredits = 220;
  if (creditsEarned === null) return {
    creditsEarned, requiredCredits, creditsRemaining: null, graduationProgress: null,
    gaps: ["Confirm completed course credits to calculate graduation progress."],
  };
  const graduationProgress = Math.min(100, Math.round((creditsEarned / requiredCredits) * 100));

  return {
    creditsEarned,
    requiredCredits,
    creditsRemaining: Math.max(0, requiredCredits - creditsEarned),
    graduationProgress,
    gaps: creditsEarned < requiredCredits ? [`${requiredCredits - creditsEarned} credits remaining for graduation benchmark.`] : [],
  };
}
