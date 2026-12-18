"use client";

import { useEffect, useState } from "react";
import {
  PlaybookButton,
  PlaybookCard,
  PlaybookGrid,
  PlaybookHero,
  PlaybookPage,
  PlaybookPill,
} from "@/components/ui";

const roles = ["", "mentor", "teacher", "counselor", "coach", "administrator"];

type Availability = "" | "open" | "at_capacity";

type DirectorySupporter = {
  id: string;
  role: string;
  display_name: string;
  organization?: string | null;
  expertise?: string[] | null;
  mentor_availability?: "open" | null;
};

export default function MentorConnectPage() {
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [expertise, setExpertise] = useState("");
  const [searchVersion, setSearchVersion] = useState(0);
  const [mentors, setMentors] = useState<DirectorySupporter[]>([]);
  const [ownAvailability, setOwnAvailability] = useState<Availability | null>(null);
  const [saveStatus, setSaveStatus] = useState<"saving" | "saved" | "error" | null>(null);
  const [searchStatus, setSearchStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearchStatus("loading");
      try {
        const res = await fetch(
          `/api/mentor-directory?q=${encodeURIComponent(q)}&role=${encodeURIComponent(role)}`,
          { signal: controller.signal },
        );
        if (!res.ok) throw new Error("Directory search failed");
        const json = await res.json();
        if (!controller.signal.aborted) {
          setMentors(json.mentors || []);
          setOwnAvailability(json.ownProfile ? json.ownProfile.mentor_availability ?? "" : null);
          setSearchStatus("ready");
        }
      } catch {
        if (!controller.signal.aborted) {
          setMentors([]);
          setOwnAvailability(null);
          setSearchStatus("error");
        }
      }
    }, 0);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [q, role, searchVersion]);

  async function saveAvailability(availability: Availability) {
    setSaveStatus("saving");
    try {
      const res = await fetch("/api/mentor-directory", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ availability: availability || null }),
      });
      if (!res.ok) throw new Error("Availability update failed");
      setOwnAvailability(availability);
      setSaveStatus("saved");
      setSearchVersion((version) => version + 1);
    } catch {
      setSaveStatus("error");
    }
  }

  const expertiseOptions = [...new Set(mentors.flatMap((person) => person.expertise ?? []))];
  if (expertise && !expertiseOptions.includes(expertise)) expertiseOptions.push(expertise);
  expertiseOptions.sort((a, b) => a.localeCompare(b));
  const results = expertise
    ? mentors.filter((person) => person.expertise?.includes(expertise))
    : mentors;

  return (
    <PlaybookPage>
      <PlaybookHero
        eyebrow="Mentor Connect"
        title="Find mentors, coaches, teachers, counselors, and administrators."
        subtitle="Accepted supporters can become searchable directory resources while private scholar data stays permission-protected."
      >
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 18 }}>
          <PlaybookButton href="/invitations">Invite Supporter</PlaybookButton>
          <PlaybookButton href="/support-network" variant="secondary">My Support Network</PlaybookButton>
        </div>
      </PlaybookHero>

<details><summary>Check Mentor Fit</summary><p><label><input type="checkbox" /> Mentors who explain their goals clearly</label></p><p><label><input type="checkbox" /> Mentors with expertise in my area of interest</label></p><p><label><input type="checkbox" /> Mentors available at my preferred times</label></p><p><strong>Checks reset on reload.</strong></p></details>
      <PlaybookCard eyebrow="Search Directory" title="Who can help?">
        <div style={searchRow}>
          <input aria-label="Search directory" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, organization, expertise..." style={input} />
          <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)} style={input}>
            {roles.map((r) => <option key={r} value={r}>{r || "all roles"}</option>)}
          </select>
          <button onClick={() => setSearchVersion((version) => version + 1)} style={button}>Search</button>
          <label>
            Published expertise
            <select value={expertise} onChange={(e) => setExpertise(e.target.value)} style={input}>
              <option value="">Any expertise</option>
              {expertiseOptions.map((label) => <option key={label} value={label}>{label}</option>)}
            </select>
          </label>
        </div>
      </PlaybookCard>

      {ownAvailability !== null && (
        <PlaybookCard eyebrow="My directory profile" title="Mentoring availability">
          <p>Open availability is shown to people who can find your profile. At capacity removes your profile from Mentor Connect results.</p>
          <label>
            My availability
            <select
              value={ownAvailability}
              onChange={(e) => void saveAvailability(e.target.value as Availability)}
              disabled={saveStatus === "saving"}
              style={input}
            >
              <option value="">Availability not listed</option>
              <option value="open">Open to requests</option>
              <option value="at_capacity">At capacity</option>
            </select>
          </label>
          <p role="status">
            {saveStatus === "saving" && "Saving availability…"}
            {saveStatus === "saved" && "Availability saved."}
            {saveStatus === "error" && "Unable to save availability. Try again."}
          </p>
        </PlaybookCard>
      )}
      <div role="status">
        {searchStatus === "loading" && "Loading directory results…"}
        {searchStatus === "error" && "Unable to load the directory. Try searching again."}
        {searchStatus === "ready" && results.length === 0 && "No supporters match your filters."}
      </div>
      <PlaybookGrid>
        {searchStatus === "ready" && results.map((person) => (
          <PlaybookCard key={person.id} eyebrow={person.role} title={person.display_name}>
            <p style={body}>{person.organization || "Independent supporter"}</p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {(person.expertise || []).map((x: string) => <PlaybookPill key={x}>{x}</PlaybookPill>)}
            </div>
            {expertise && <p style={body}>Published expertise matches: {expertise}</p>}
            <p style={body}>{person.mentor_availability === "open" ? "Open to requests" : "Availability not listed"}</p>
            <div style={{ marginTop: 14 }}>
              <PlaybookButton href="/invitations">Request Connection</PlaybookButton>
            </div>
          </PlaybookCard>
        ))}
      </PlaybookGrid>
    </PlaybookPage>
  );
}

const searchRow: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 };
const input: React.CSSProperties = { border: "1px solid #E2E8F0", borderRadius: 12, padding: 12 };
const button: React.CSSProperties = { border: 0, borderRadius: 12, background: "#0F172A", color: "#F8F7F4", padding: "12px 16px", fontWeight: 900 };
const body: React.CSSProperties = { color: "#64748B", lineHeight: 1.6 };
