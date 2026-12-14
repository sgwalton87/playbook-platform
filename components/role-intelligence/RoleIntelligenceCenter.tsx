"use client";

import { useState } from "react";
import type { PlaybookRoleOS } from "@/lib/role-os";
import {
  buildRoleRecommendations,
  buildRoleScenarios,
} from "@/lib/role-intelligence";

const roles: PlaybookRoleOS[] = [
  "learner",
  "family",
  "educator",
  "counselor",
  "coach",
  "mentor",
  "district",
  "university",
  "recruiter",
  "admissions",
  "employer",
  "transition-youth",
  "community",
];

export default function RoleIntelligenceCenter() {
  const [role, setRole] = useState<PlaybookRoleOS>("learner");

  const rec = buildRoleRecommendations(role);
  const scenario = buildRoleScenarios(role);
  const explanation = rec.signal + " This scenario is illustrative, not a verified benefit or financial projection.";

  return (
    <main style={page}>
      <section style={hero}>
        <p style={eyebrow}>Role-Aware Intelligence Platform</p>
        <h1 style={title}>One governed signal. Thirteen role-aware experiences.</h1>
        <p style={sub}>
          Recommendations and scenarios now change based on the user&apos;s relationship to the scholar.
        </p>
      </section>

      <section style={roleBar}>
        {roles.map((item) => (
          <button
            key={item}
            onClick={() => setRole(item)}
            style={{
              ...roleButton,
              background: role === item ? "#0F172A" : "#fff",
              color: role === item ? "#fff" : "#0F172A",
            }}
          >
            {item}
          </button>
        ))}
      </section>

      <section style={grid}>
        <article style={card}>
          <p style={eyebrow}>Recommendations</p>
          <h2 style={cardTitle}>{rec.signal}</h2>
          <div style={list}>
            {rec.recommendations.map((item) => (
              <div key={item} style={action}>
                <span style={check}>✓</span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <span>{item}</span>
                  <RecommendationChoice key={role} title={item} />
                </div>
              </div>
            ))}
          </div>
        </article>

        <article style={card}>
          <p style={eyebrow}>Scenario</p>
          <h2 style={cardTitle}>{scenario.scenario}</h2>

          <p style={body}>Illustrative planning scenario only. No verified outcome, scholarship award, or numeric impact is predicted here. Connect authorized Scholar Record evidence to receive personalized, explainable guidance.</p>
        </article>
      </section>

      <section style={explain}>
        <p style={eyebrow}>Explanation</p>
        <h2 style={cardTitle}>Why this matters</h2>
        <p style={body}>{explanation}</p>
      </section>
    </main>
  );
}

const page: React.CSSProperties = {
  minHeight: "100vh",
  background: "#F8F7F4",
  padding: 32,
  fontFamily: "system-ui, sans-serif",
};

const hero: React.CSSProperties = {
  maxWidth: 1120,
  margin: "0 auto 18px",
  background: "linear-gradient(135deg,#0F172A,#1E293B)",
  color: "#fff",
  borderRadius: 30,
  padding: 34,
};

const eyebrow: React.CSSProperties = {
  fontSize: 11,
  letterSpacing: ".14em",
  textTransform: "uppercase",
  fontWeight: 950,
  color: "#F97316",
  margin: 0,
};

const title: React.CSSProperties = {
  fontSize: 54,
  lineHeight: 1,
  margin: "12px 0",
};

const sub: React.CSSProperties = {
  color: "#CBD5E1",
  fontSize: 17,
  lineHeight: 1.6,
  maxWidth: 820,
};

const roleBar: React.CSSProperties = {
  maxWidth: 1120,
  margin: "0 auto 18px",
  display: "flex",
  gap: 8,
  flexWrap: "wrap",
};

const roleButton: React.CSSProperties = {
  border: "1px solid #E2E8F0",
  borderRadius: 999,
  padding: "9px 12px",
  fontWeight: 900,
  cursor: "pointer",
  textTransform: "capitalize",
};

const grid: React.CSSProperties = {
  maxWidth: 1120,
  margin: "0 auto 18px",
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit,minmax(340px,1fr))",
  gap: 16,
};

const card: React.CSSProperties = {
  background: "#fff",
  border: "1px solid #E2E8F0",
  borderRadius: 24,
  padding: 24,
  boxShadow: "0 16px 40px rgba(15,23,42,.06)",
};

const cardTitle: React.CSSProperties = {
  color: "#0F172A",
  fontSize: 26,
  lineHeight: 1.15,
  margin: "8px 0 14px",
};

const list: React.CSSProperties = {
  display: "grid",
  gap: 10,
};

const action: React.CSSProperties = {
  display: "flex",
  gap: 10,
  alignItems: "center",
  color: "#0F172A",
  fontWeight: 800,
  fontSize: 14,
};

const check: React.CSSProperties = {
  width: 22,
  height: 22,
  borderRadius: 999,
  background: "#10B981",
  color: "#fff",
  display: "grid",
  placeItems: "center",
  fontSize: 12,
  fontWeight: 900,
};

const explain: React.CSSProperties = {
  maxWidth: 1120,
  margin: "0 auto",
  background: "#fff",
  border: "1px solid #E2E8F0",
  borderRadius: 24,
  padding: 24,
};

const body: React.CSSProperties = {
  color: "#64748B",
  fontSize: 15,
  lineHeight: 1.65,
};

function RecommendationChoice({ title }: { title: string }) {
  const [choice, setChoice] = useState<string | null>(null);
  return (
    <div role="group" aria-label={`Choice for ${title}`} style={{ marginTop: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {["Accept","Defer","Dismiss"].map((selected) => (
          <button
            key={selected}
            type="button"
            aria-pressed={choice === selected}
            onClick={() => setChoice((current) => current === selected ? null : selected)}
            style={{
              minHeight: 44, borderRadius: 12, padding: "8px 12px", cursor: "pointer",
              background: choice === selected ? "var(--pb-navy)" : "var(--pb-white)",
              color: choice === selected ? "var(--pb-white)" : "var(--pb-navy)",
              border: "1px solid var(--pb-navy)",
            }}
          >
            {selected}
          </button>
        ))}
      </div>
      <small role="status">{choice ? "Selected: " + choice + ". Press again to undo." : "No choice selected."}</small>
      <small style={{ display: "block" }}>Local only. Leaving this view resets choices.</small>
    </div>
  );
}
