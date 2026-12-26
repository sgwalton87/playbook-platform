import type { AcademicCourse, AGCategory } from "@/lib/academic-intelligence/types";
import { AG_REQUIREMENTS, AG_SUBJECT_NAMES } from "@/lib/agCourses";
import { academicNumber } from "@/lib/scholar/academic-values";

// A subject total cannot establish a grade, credits or completion of a current class.
export function progressCourses(rows: unknown[]): AcademicCourse[] {
  const courses: AcademicCourse[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object" || !("years_completed" in row) || !("subject" in row)) continue;
    const years = academicNumber(row.years_completed);
    if (years === null || typeof row.subject !== "string" || !row.subject.trim()) continue;
    const subject = row.subject.trim();
    const category = /^[A-G]$/.test(subject) ? subject as AGCategory : undefined;
    const label = "subject_name" in row && typeof row.subject_name === "string" ? row.subject_name.trim() : "";
    const required = "years_required" in row ? academicNumber(row.years_required) : null;
    const target = required ?? (category ? AG_REQUIREMENTS[category] : null);
    courses.push({
      subject, name:category ? AG_SUBJECT_NAMES[category] : label || subject,
      credits:null, agCategory:category,
      completed:target !== null && target > 0 && years >= target,
    });
  }
  return courses;
}
