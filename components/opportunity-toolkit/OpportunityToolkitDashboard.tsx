"use client";

import SectionPdf from "@/components/playbook-record/SectionPdf";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { previewFile } from "@/lib/playbook-record/preview";
import { packetLimits, parsePacketDraft } from "@/lib/opportunity-toolkit/packetDraft";
import { PORTFOLIO_SHARE_TARGET_USES } from "@/lib/portfolio-sharing";

import {
  buildApplicationPlan,
  buildBragSheet,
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
        <PlaybookMetric label="Portfolio format" value="Draft PDF" />
        <PlaybookMetric label="Sample application" value={plan.status.replaceAll("_", " ")} />
      </PlaybookMetrics>

      <LearnerDraft />
      <h2>Examples and planning tools</h2>
      <p>These examples stay out of your portfolio.</p>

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

function LearnerDraft() {
  const [owner, setOwner] = useState<string | null | undefined>(undefined);
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    const {data: {subscription}} = supabase.auth.onAuthStateChange((_event, session) => {
      setOwner(session?.user.id ?? null);
    });
    const clear = () => setGeneration(value => value + 1);
    window.addEventListener("pagehide", clear);
    return () => {
      window.removeEventListener("pagehide", clear);
      subscription.unsubscribe();
    };
  }, []);
  if (owner === undefined) return <p role="status">Opening your toolkit…</p>;
  return <ResumeDraft key={JSON.stringify([owner, generation])} owner={owner}/>;
}

function ResumeDraft({owner}: {owner: string | null}) {
  const [purpose, setPurpose] = useState("college");
  const [goals, setGoals] = useState("");
  const [proud, setProud] = useState("");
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

  const request = JSON.stringify({
    scholarId: owner, scholarName: name.trim(), headline: headline.trim(), targetUse: purpose,
    sections: visible.map(({title, text}) => ({title, text: text.trim()})),
    goals: goals.trim(), proudMoments: proud.trim(),
  });

  function move(index: number, change: number) {
    const target = index + change;
    if (target < 0 || target >= sections.length) return;
    const reordered = sections.slice();
    const [section] = reordered.splice(index, 1);
    reordered.splice(target, 0, section);
    setSections(reordered);
  }

  return (
    <section aria-labelledby="draft-heading" style={{ background: "#fff", borderRadius: 20, padding: 20, color: "#071a35", margin: "20px 0" }}>
      <h2 id="draft-heading">Build your résumé</h2>
      <p>Use your own facts. This draft clears when you leave, reload or switch accounts. Save a copy before leaving.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: 20 }}>
        <div>
          <label>Full name<input maxLength={packetLimits.name} autoComplete="off" style={draftField} value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label>Headline<input maxLength={packetLimits.headline} autoComplete="off" style={draftField} value={headline} onChange={(event) => setHeadline(event.target.value)} /></label>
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
                  <textarea maxLength={packetLimits.section} rows={4} aria-label={section.title + " details"} style={draftField} value={section.text}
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
            <SectionPdf label="Preview résumé" draftTitle="My résumé" summary={draft} disabled={!visible.length}/>
          </div>
          <article aria-label="Résumé preview" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", padding: 12 }}>{draft}</article>
          <h3>Build your portfolio PDF</h3>
          <label>Portfolio purpose<select style={draftField} value={purpose} onChange={e => setPurpose(e.target.value)}>
            {PORTFOLIO_SHARE_TARGET_USES.map(use => <option key={use} value={use}>
              {use === "nil" ? "NIL" : use[0].toUpperCase() + use.slice(1)}
            </option>)}
          </select></label>
          <p>Add highlights for your brag sheet, or leave these fields blank.</p>
          <label>My goals<textarea rows={3} maxLength={packetLimits.reflection} style={draftField}
            value={goals} onChange={e => setGoals(e.target.value)}/></label>
          <label>What I am proud of<textarea rows={3} maxLength={packetLimits.reflection} style={draftField}
            value={proud} onChange={e => setProud(e.target.value)}/></label>
          <p>Preview sends your name, headline, checked sections and highlights to Playbook to make an unverified PDF.
            No one receives a copy. Review it before you download.</p>
          {owner ? <PortfolioPreview key={request} request={request}/> : <p>Sign in to make a portfolio PDF.</p>}
        </div>
      </div>
    </section>
  );
}

const draftField: React.CSSProperties = { display: "block", boxSizing: "border-box", width: "100%", font: "inherit", color: "#071a35", background: "white", border: "1px solid #64748b", borderRadius: 10, padding: 10, margin: "4px 0 12px" };
const draftButton: React.CSSProperties = { minHeight: 44, minWidth: 44, padding: "8px 12px", fontSize: 16, border: "1px solid #64748b", borderRadius: 12, cursor: "pointer" };

function PortfolioPreview({request}: {request: string}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const dismiss = useRef<(() => void) | null>(null);
  const draft = parsePacketDraft(JSON.parse(request));

  // Remount on draft changes so an older download cannot replace the current one.
  useLayoutEffect(() => {
    const invalidate = () => {
      pending.current?.abort();
      pending.current = null;
      dismiss.current?.();
      dismiss.current = null;
    };
    const hide = () => {
      if (!document.hidden) return;
      invalidate();
      setBusy(false);
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      invalidate();
    };
  }, []);

  async function preview() {
    if (!draft || busy || pending.current || document.hidden) return;
    dismiss.current?.();
    dismiss.current = null;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    const current = () => !controller.signal.aborted && !document.hidden;
    try {
      const response = await fetch("/api/portfolio/pdf", {
        method: "POST", credentials: "same-origin", cache: "no-store", signal: controller.signal,
        headers: {"Content-Type":"application/json"}, body: request,
      });
      if (!current()) return;
      if (response.status === 401 || response.status === 403) {
        setError("Check that you are signed in with your active learner account.");
        return;
      }
      if (response.status !== 200 || response.headers.get("content-type")?.split(";")[0] !== "application/pdf") {
        throw new Error();
      }
      const bytes = await response.arrayBuffer();
      if (!current()) return;
      const decoder = new TextDecoder();
      if (decoder.decode(bytes.slice(0,5)) !== "%PDF-" || !decoder.decode(bytes.slice(-32)).trimEnd().endsWith("%%EOF")) {
        throw new Error();
      }
      const sections = draft.sections.map(row => ({title:row.title, lines:row.text.split("\n")}));
      if (draft.goals) sections.push({title:"My goals", lines:draft.goals.split("\n")});
      if (draft.proudMoments) sections.push({title:"What I am proud of", lines:draft.proudMoments.split("\n")});
      dismiss.current = previewFile(new Blob([bytes], {type:"application/pdf"}), "Playbook-Portfolio.pdf", {
        title: draft.scholarName,
        note: [draft.headline, draft.targetUse.toUpperCase(), "Personal draft / Unverified"].filter(Boolean).join(" · "),
        sections,
      }, current);
    } catch {
      if (current()) setError("We couldn't open your portfolio. Your draft is still here. Try again.");
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  return <>
    {!draft && <p>Enter your name and add details to at least one checked section.</p>}
    <button style={{...draftButton, background:"#102A45", color:"white", opacity: draft ? 1 : 0.65}}
      type="button" disabled={!draft || busy} onClick={preview}>Preview portfolio PDF</button>
    {busy && <p role="status">Preparing your portfolio…</p>}
    {error && <p role="alert">{error}</p>}
  </>;
}
