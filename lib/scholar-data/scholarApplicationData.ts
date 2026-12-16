type Row = Record<string, unknown>;
type Input = {
  profile?: Row;
  courses?: Row[];
  certificates?: Row[];
  evidence?: Row[];
  goals?: Row[];
  athletics?: Row[];
};

function label(...fields: unknown[]): string {
  for (const field of fields) {
    if (typeof field === "string" && field.trim()) return field.trim();
  }
  return "";
}

function titles(rows: Row[] = []) {
  return rows.map(row => label(row?.title, row?.name)).filter(Boolean).map(title => ({ title }));
}

// Only pass previously authorized rows. Never spread a source row into an engine.
export function buildCompassFromScholarData(input: Input) {
  return { goals: titles(input.goals), courses: titles(input.courses) };
}

export function buildScholarApplicationData(input: Input) {
  const p = input.profile || {};
  const school = label(p.school);
  return {
    name: [label(p.first_name), label(p.last_name)].filter(Boolean).join(" ") || label(p.full_name) || "Scholar",
    headline: label(p.headline) || "Emerging scholar and future-ready leader",
    education: school ? [school] : [],
    ...buildCompassFromScholarData(input),
    certificates: titles(input.certificates),
    evidence: titles(input.evidence),
    athletics: (input.athletics || []).map(row => label(row?.sport, row?.title)).filter(Boolean).map(sport => ({ sport })),
  };
}

export function buildResumeFromScholarData(data: ReturnType<typeof buildScholarApplicationData>) {
  return {
    name: data.name,
    headline: data.headline,
    sections: {
      education: data.education,
      courses: data.courses.map(c => c.title),
      certificates: data.certificates.map(c => c.title),
      evidence: data.evidence.map(e => e.title),
      goals: data.goals.map(g => g.title),
      athletics: data.athletics.map(a => a.sport),
    },
  };
}
