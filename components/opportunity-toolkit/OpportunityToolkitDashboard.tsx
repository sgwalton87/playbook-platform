"use client";

import { useState } from "react";

import {
  buildApplicationPlan,
  buildBragSheet,
  buildPortfolioPacket,
  buildRecommendationLetter,
  buildResumeProfile,
  getLetterRequestChecklist,
  scoreResumeReadiness,
} from "@/lib/opportunity-toolkit";
import {
  PlaybookCard,
  PlaybookGrid,
  PlaybookHero,
  PlaybookMetric,
  PlaybookMetrics,
  PlaybookPage,
  PlaybookPill,
} from "@/components/ui";

export default function OpportunityToolkitDashboard() {
  const resume = buildResumeProfile({
    name: "Scholar",
    headline: "Scholar-athlete, future health leader, and community builder",
    education: ["Oakland High School — Class of 2027"],
    leadership: ["Peer mentor", "Team captain"],
    athletics: ["Varsity basketball"],
    awards: ["Academic growth recognition"],
    skills: ["Communication", "Leadership", "Research"],
    projects: ["Health careers pathway project"],
  });

  const readiness = scoreResumeReadiness(resume);

  const bragSheet = buildBragSheet({
    scholarName: "Scholar",
    goals: ["Attend college", "Explore health careers", "Earn scholarships"],
    proudMoments: ["Improved academic consistency", "Led teammates through adversity"],
    challengesOvercome: ["Balanced athletics and academics"],
    leadership: ["Team captain", "Peer mentor"],
    evidence: ["Biology lab reflection", "Verified transcript progress"],
  });

  const letter = buildRecommendationLetter({
    scholarName: "Scholar",
    recommenderName: "Coach Taylor",
    recommenderRole: "coach",
    opportunityName: "Health Careers Internship",
    strengths: ["discipline", "leadership", "resilience"],
    evidence: ["Consistent practice attendance", "Academic improvement", "Team leadership"],
  });

  const packet = buildPortfolioPacket({
    scholarName: "Scholar",
    resume,
    bragSheet,
    recommendationLetter: letter,
    evidenceLinks: ["Biology evidence", "Athletic profile"],
    targetUse: "internship",
  });

  const plan = buildApplicationPlan({
    opportunityName: "Health Careers Internship",
    opportunityType: "internship",
    deadline: "2026-09-01",
    missingItems: ["Final resume review", "Upload recommendation letter"],
  });

  return (
    <PlaybookPage>
      <PlaybookHero
        eyebrow="Beta 3.3 — Opportunity Application Toolkit"
        title="Resume, recommendations, brag sheet, portfolio, and application support."
        subtitle="Playbook now helps scholars present themselves powerfully for colleges, scholarships, internships, jobs, recruiting, and NIL opportunities."
      />

      <PlaybookMetrics>
        <PlaybookMetric label="Sample Resume Readiness" value={`${readiness.score}%`} />
        <PlaybookMetric label="Letter Checklist" value={`${getLetterRequestChecklist().length} steps`} />
        <PlaybookMetric label="Portfolio Packet" value={packet.exportStatus.replaceAll("_", " ")} />
        <PlaybookMetric label="Application Status" value={plan.status.replaceAll("_", " ")} />
      </PlaybookMetrics>

      <ResumeDraft />

      <PlaybookGrid>
        <PlaybookCard eyebrow="Sample Resume" title={resume.name}>
          <p style={body}>{resume.headline}</p>
          <PlaybookPill>{readiness.filledSections}/{readiness.totalSections} sections filled</PlaybookPill>
        </PlaybookCard>

        <PlaybookCard eyebrow="Recommendation Letter Studio" title="Draft stronger letters">
          <p style={body}>{letter.slice(0, 220)}...</p>
          <PlaybookPill>draft ready</PlaybookPill>
        </PlaybookCard>

        <PlaybookCard eyebrow="Brag Sheet" title="Evidence for recommenders">
          <p style={body}>{bragSheet.summary}</p>
          <PlaybookPill>{bragSheet.evidence.length} evidence items</PlaybookPill>
        </PlaybookCard>

        <PlaybookCard eyebrow="Portfolio Export" title={packet.title}>
          <p style={body}>Target use: {packet.targetUse}</p>
          <PlaybookPill>{packet.exportStatus.replaceAll("_", " ")}</PlaybookPill>
        </PlaybookCard>

        <PlaybookCard eyebrow="Application Assistant" title={plan.opportunityName}>
          {plan.nextSteps.map((step) => (
            <p key={step} style={body}>✓ {step}</p>
          ))}
          <PlaybookPill>{plan.status.replaceAll("_", " ")}</PlaybookPill>
        </PlaybookCard>
      </PlaybookGrid>
    </PlaybookPage>
  );
}

const body: React.CSSProperties = {
  color: "#64748B",
  lineHeight: 1.6,
};

const draftHints = ["Describe a job or internship where you demonstrated your skills and responsibilities.","Explain a time when you led a group and how you made decisions.","Detail a project you worked on, including your role and the outcome."];
const sectionHints = {
  Education: "List your school, field of study and dates.",
  Experience: draftHints[0],
  Leadership: draftHints[1],
  Projects: draftHints[2],
  Skills: "Include skills you can demonstrate for this opportunity.",
  Awards: "Name the award, issuer and date.",
  Athletics: "Describe your team, role and seasons.",
};

function ResumeDraft() {
  const [name, setName] = useState("");
  const [headline, setHeadline] = useState("");
  const [sections, setSections] = useState(() =>
    Object.entries(sectionHints).map(([title, hint]) => ({ title, hint, text: "", included: true }))
  );
  const visible = sections.filter((section) => section.included && section.text.trim().length > 0);
  const draft = [
    [name.trim(), headline.trim()].filter(Boolean).join("\n"),
    ...visible.map((section) => section.title + "\n" + section.text.trim()),
  ].filter(Boolean).join("\n\n");

  function move(index: number, change: number) {
    const target = index + change;
    if (target < 0 || target >= sections.length) return;
    const reordered = sections.slice();
    const [section] = reordered.splice(index, 1);
    reordered.splice(target, 0, section);
    setSections(reordered);
  }

  function download() {
    const url = URL.createObjectURL(new Blob([draft], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "resume-draft.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section aria-labelledby="draft-heading" style={{ background: "#fff", borderRadius: 20, padding: 20, color: "#071a35", margin: "20px 0" }}>
      <h2 id="draft-heading">Build your résumé</h2>
      <p>Start with your own facts. This unverified draft stays in this tab and clears on reload. Download it before leaving.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: 20 }}>
        <div>
          <label>Full name<input autoComplete="off" style={draftField} value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label>Headline<input autoComplete="off" style={draftField} value={headline} onChange={(event) => setHeadline(event.target.value)} /></label>
          <p>Open a section to edit it. Uncheck it to hide it without losing your text.</p>
          {sections.map((section, index) => (
            <div key={section.title} style={{ borderTop: "1px solid #d3dae4", padding: "12px 0" }}>
              <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <label style={{ flex: 1, display: "flex", alignItems: "center", minHeight: 44, gap: 6 }}>
                  <input type="checkbox" checked={section.included} aria-label={"Include " + section.title}
                    onChange={() => setSections(sections.map((row) => row === section ? { ...row, included: !row.included } : row))} />
                  <strong>{section.title}</strong>
                </label>
                {[-1, 1].map((step) => (
                  <button key={step} type="button" style={draftButton}
                    aria-label={"Move " + section.title + (step < 0 ? " up" : " down")}
                    disabled={index + step < 0 || index + step >= sections.length}
                    onClick={() => move(index, step)}>{step < 0 ? "↑" : "↓"}</button>
                ))}
              </div>
              <details>
                <summary style={{ cursor: "pointer", padding: "8px 0", color: "#9a3412" }}>Edit {section.title}</summary>
                <label>{section.hint}
                  <textarea rows={4} aria-label={section.title + " details"} style={draftField} value={section.text}
                    onChange={(event) => setSections(sections.map((row) => row === section ? { ...row, text: event.target.value } : row))} />
                </label>
              </details>
            </div>
          ))}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ background: "#fff7ed", padding: 16, borderRadius: 14 }}>
            <h3 style={{ margin: 0 }}>Your draft</h3>
            <p role="status">{visible.length ? visible[0].title + " appears first because it is the highest included section with text. Move the most relevant evidence up." : "Add details to an included section to begin."}</p>
            <p role="status">{visible.some(section => /[0-9]/.test(section.text)) ? 'Please verify numbers in your draft.' : 'This is a draft.'}</p>
            <button type="button" disabled={!visible.length} onClick={download}
              style={{ ...draftButton, background: visible.length ? "#071a35" : "#475569", color: "white" }}>Download text draft</button>
          </div>
          <article aria-label="Résumé preview" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", padding: 12 }}>{draft}</article>
        </div>
      </div>
    </section>
  );
}

const draftField: React.CSSProperties = { display: "block", boxSizing: "border-box", width: "100%", font: "inherit", color: "#071a35", background: "white", border: "1px solid #64748b", borderRadius: 10, padding: 10, margin: "4px 0 12px" };
const draftButton: React.CSSProperties = { minHeight: 44, minWidth: 44, padding: "8px 12px", fontSize: 16, border: "1px solid #64748b", borderRadius: 12, cursor: "pointer" };
