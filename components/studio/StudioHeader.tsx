"use client";

export default function StudioHeader({ status }: { status: { build: string } }) {
  const build = status.build.trim();
  const unavailable = !build || build === "Not connected";
  return (
    <header style={header}>
      <div>
        <p style={eyebrow}>Operating Console</p>
        <h1 style={title}>Playbook Studio</h1>
        <p style={sub}>{unavailable ? "Studio has no live build data. Check Morning Review for recent workflow runs." : "Build, demo, monitor, and evolve Playbook OS."}</p>
      </div>

      <div role="status" style={pill}>{unavailable ? "Build status unavailable" : `Build: ${build}`}</div>
    </header>
  );
}

const header: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "flex-start",
  flexWrap: "wrap",
  gap: 16,
  marginBottom: 22,
};

const eyebrow: React.CSSProperties = {
  fontSize: 11,
  letterSpacing: ".14em",
  textTransform: "uppercase",
  color: "#F97316",
  fontWeight: 950,
  margin: 0,
};

const title: React.CSSProperties = {
  fontSize: "clamp(30px, 8vw, 46px)",
  lineHeight: 1,
  margin: "8px 0",
  color: "#0F172A",
};

const sub: React.CSSProperties = {
  color: "#64748B",
  margin: 0,
};

const pill: React.CSSProperties = {
  background: "#E2E8F0",
  color: "#334155",
  borderRadius: 999,
  padding: "10px 14px",
  fontWeight: 950,
  fontSize: 13,
};
