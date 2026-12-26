"use client";
import { useRef } from "react";
import { prepareEdit, type PendingEdit } from "@/lib/onboarding/profileCommand";
import { stableProfileSnapshot } from "@/lib/onboarding/stableSnapshot";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { isPlatformOperatorRole } from "@/lib/auth/platformOperator";
import MyAgreements from "@/components/profile/MyAgreements";
import SportPositionField from "@/components/profile/SportPositionField";
import AuthorizedAdminAccess from "@/components/profile/AuthorizedAdminAccess";
import BrandPartnerLogoControl from "@/components/profile/BrandPartnerLogoControl";
import ActivityProfileField from "@/components/profile/ActivityProfileField";
import { getOnboardingSteps } from "@/lib/onboarding/engine";
import { ALL_COLLEGE_OPTIONS, CAREER_OPTIONS, CALIFORNIA_DISTRICTS } from "@/lib/onboarding";
import { PLAYBOOK_ROLES, requirePlaybookRole, type PlaybookRole } from "@/lib/roles/registry";
import type { OnboardingValue } from "@/lib/onboarding/types";
import { getRoleEditableFields } from "@/lib/onboarding/editableFields";

type SavedProfile = {
  id: string;
  editor_revision: string | null;
  role: string | null;
  profile_mode: string | null;
  first_name: string | null;
  last_name: string | null;
  full_name: string | null;
  bio: string | null;
  onboarding_data: Record<string, OnboardingValue> | null;
};

const shell: React.CSSProperties = { minHeight: "100vh", background: "linear-gradient(160deg, #06172d 0%, #102d50 220px, #f5f7fc 220px)", padding: "clamp(16px, 4vw, 32px) 16px 140px", color: "#0f172a", fontFamily: "\'Hanken Grotesk\', system-ui, sans-serif" };
const inputStyle: React.CSSProperties = { width: "100%", padding: "13px 14px", borderRadius: 12, border: "1px solid #cbd5e1", background: "#fff", color: "#0f172a", fontSize: 16, boxSizing: "border-box" };
const labelStyle: React.CSSProperties = { display: "block", fontSize: 13, fontWeight: 700, marginBottom: 8 };

type ProfileAccess = { id: string; role: string | null; profile_mode: string | null; is_active: boolean | null };

function editorRole(row: ProfileAccess | null, owner: string): PlaybookRole | null {
  if (!row || row.id !== owner || row.is_active !== true || isPlatformOperatorRole(row.role)) return null;
  const raw = row.profile_mode ?? row.role;
  if (typeof raw !== "string") return null;
  try {
    const role = requirePlaybookRole(raw);
    return Object.hasOwn(PLAYBOOK_ROLES, role) ? role : null;
  } catch { return null; }
}

const PROFILE_TIMEOUT_MS = 120_000;

export function RoleProfileEditor({ mode = "standard" }: { mode?: "standard" | "athlete" }) {
  const router = useRouter();
  const editGeneration = useRef(0);
  const activeSave = useRef<symbol | null>(null);
  const pendingEdit = useRef<PendingEdit | null>(null);
  const [profile, setProfile] = useState<SavedProfile | null>(null);
  const [role, setRole] = useState<PlaybookRole | null>(null);
  const [answers, setAnswers] = useState<Record<string, OnboardingValue>>({});
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [pending, setPending] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    function failedRead() {
      if (!active) return;
      active = false;
      setNotice("Your profile could not be loaded.");
      setPending(false);
    }
    const deadline = window.setTimeout(failedRead, PROFILE_TIMEOUT_MS);
    let owner: string | undefined;
    function accountChanged() {
      if (!active) return;
      active = false;
      window.clearTimeout(deadline);
      activeSave.current = null;
      pendingEdit.current = null;
      setSaving(false);
      setDirty(false);
      setProfile(null);
      setRole(null);
      setAnswers({});
      setNotice("Your sign-in changed. Check your account before opening your profile again.");
      setPending(false);
    }
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "SIGNED_OUT" || (owner && session?.user.id !== owner)) {
        accountChanged();
        return;
      }
      owner = session?.user.id;
    });
    async function load() {
      const { data: auth } = await supabase.auth.getUser();
      if (!active) return;
      if (!auth.user) { router.replace("/login"); return; }
      if (owner && owner !== auth.user.id) { accountChanged(); return; }
      owner = auth.user.id;
      const { data: p, error } = await supabase.from("profiles")
        .select("id,editor_revision,role,profile_mode,is_active,first_name,last_name,full_name,bio,onboarding_data")
        .eq("id", auth.user.id).single();
      if (!active) return;
      if (error || !p || p.id !== auth.user.id) { failedRead(); return; }
      const canonical = editorRole(p, auth.user.id);
      if (!canonical) { failedRead(); return; }
      const record = p as SavedProfile;
      const saved = record.onboarding_data && typeof record.onboarding_data === "object" && !Array.isArray(record.onboarding_data)
        ? record.onboarding_data : {};
      setProfile(record);
      setRole(canonical);
      const fullName = String(saved.full_name ?? record.full_name ?? "").trim();
      const nameParts = fullName.split(/\s+/).filter(Boolean);
      const fallbackFirst = nameParts[0] ?? "";
      const fallbackLast = nameParts.length > 1 ? nameParts.slice(1).join(" ") : "";
      // Never overwrite an explicitly saved name, but fill sparse legacy profiles
      // from their existing full_name value rather than presenting blank inputs.
      setDirty(false);
      setAnswers({
        ...saved,
        first_name: saved.first_name || record.first_name || fallbackFirst,
        last_name: saved.last_name || record.last_name || fallbackLast,
        full_name: fullName,
        bio: saved.bio ?? record.bio ?? ""
      });
      setPending(false);
    }
    void load().catch(failedRead).finally(() => window.clearTimeout(deadline));
    return () => {
      active = false;
      subscription.unsubscribe();
      window.clearTimeout(deadline);
      activeSave.current = null;
    };
  }, [router, loadAttempt]);

  const steps = useMemo(() => role ? getOnboardingSteps(role) : [], [role]);
  const visibleSteps = useMemo(() => {
    if (role !== "scholar-athlete") return steps;
    const athleteSteps = new Set(["athlete-profile", "athlete-recruiting"]);
    return steps.filter(step => mode === "athlete" ? athleteSteps.has(step.id) : !athleteSteps.has(step.id));
  }, [steps, role, mode]);
  const fields = useMemo(() => getRoleEditableFields(visibleSteps), [visibleSteps]);

  const update = (key: string, value: OnboardingValue) => {
    editGeneration.current += 1;
    setNotice("");
    setDirty(true);
    setAnswers(previous => ({ ...previous, [key]: value }));
  };

  function accessChanged() {
    activeSave.current = null;
    pendingEdit.current = null;
    setSaving(false);
    setDirty(false);
    setAnswers({});
    setRole(null);
    setProfile(null);
    setNotice("Your profile access changed. Check your account again to see the latest saved answers.");
  }

  async function save() {
    if (!profile || !role || saving || activeSave.current) return;
    const attempt = Symbol();
    activeSave.current = attempt;
    const generation = editGeneration.current;
    setSaving(true);
    setNotice("");
    const timeout = window.setTimeout(() => {
      if (activeSave.current !== attempt) return;
      activeSave.current = null;
      setSaving(false);
      setDirty(true);
      setNotice("This save is taking too long to confirm. Retry the same changes or reload to check your profile.");
    }, PROFILE_TIMEOUT_MS);
    try {
      await saveAndVerify(profile, attempt, generation);
    } catch {
      if (activeSave.current === attempt) {
        setDirty(true);
        setNotice("We couldn't confirm your save. Retry the same changes or reload to check your profile.");
      }
    } finally {
      window.clearTimeout(timeout);
      if (activeSave.current === attempt) {
        activeSave.current = null;
        setSaving(false);
      }
    }
  }

  async function saveAndVerify(profile: SavedProfile, attempt: symbol, generation: number) {
    const firstName = String(answers.first_name ?? "").trim();
    const lastName = String(answers.last_name ?? "").trim();
    const fullName = [firstName, lastName].filter(Boolean).join(" ") || String(answers.full_name ?? "").trim();
    const updatedAnswers: Record<string, OnboardingValue> = { ...answers, first_name: firstName, last_name: lastName, full_name: fullName };
    // Empty UI slots are not meaningful saved answers. Preserve order of entered values.
    for (const field of fields) {
      if (field.type !== "college-list" && field.type !== "invite-list") continue;
      const list = updatedAnswers[field.key];
      if (Array.isArray(list)) {
        updatedAnswers[field.key] = list.filter((entry): entry is string =>
          typeof entry === "string" && entry.trim().length > 0
        ).map(entry => typeof entry === "string" ? entry.trim() : "");
      }
    }
    // Keep compatible persisted profile columns in sync with the private draft.
    // Only fields submitted by the member are written; never write authorization state.
    const writableLegacyFields: Record<string, string> = {
      date_of_birth: "date_of_birth", gender: "gender", school: "school",
      school_district: "school_district", grade: "grade",
      dream_school: "dream_school", intended_major: "intended_major",
      primary_sport: "sport", position: "position",
      height: "height", weight: "weight", city: "city", zip_code: "zip_code",
    };
    const compatibleUpdates: Record<string, string | null> = {};
    for (const [answerKey, column] of Object.entries(writableLegacyFields)) {
      if (Object.prototype.hasOwnProperty.call(updatedAnswers, answerKey)) {
        const value = updatedAnswers[answerKey];
        if (typeof value === "string") compatibleUpdates[column] = value.trim() || null;
      }
    }
    // Detect stale editor state before replacing the private onboarding snapshot.
    const edit = prepareEdit(pendingEdit.current,profile.id,profile.editor_revision ?? null,"role",{
      ...compatibleUpdates,
      first_name: firstName || null,
      last_name: lastName || null,
      full_name: fullName || null,
      bio: String(answers.bio ?? "") || null,
      onboarding_data: updatedAnswers,
    });
    const { data: latest, error: freshnessError } = await supabase.from("profiles")
      .select("id,role,profile_mode,is_active,onboarding_data").eq("id", profile.id).maybeSingle();
    if (activeSave.current !== attempt) return;
    if (freshnessError?.code === "42501" || (!freshnessError && editorRole(latest, profile.id) !== role)) {
      accessChanged();
      return;
    }
    if (freshnessError || !latest) {
      setNotice("Unable to check for newer changes. Please reload before saving.");
      return;
    }
    if (!edit.retry && stableProfileSnapshot(latest.onboarding_data) !== stableProfileSnapshot(profile.onboarding_data)) {
      setNotice("Your profile was updated elsewhere. Reload to review those changes before saving.");
      return;
    }
    // Never update role, verification, consent, or authorization from this editor.
    pendingEdit.current = edit.pending;
    const { data, error } = await edit.submit();
    if (activeSave.current !== attempt) return;
    if (error && "denied" in error && error.denied) { accessChanged(); return; }
    if (error || !data) { setNotice(error?.message ?? "Changes could not be saved. Please try again."); return; }
    // A successful UPDATE request alone does not certify durable persistence.
    // Read the owner-scoped row back before showing the green saved message.
    const { data: persisted, error: verifyError } = await supabase.from("profiles")
      .select("id,role,profile_mode,is_active,onboarding_data,editor_revision,first_name,last_name,full_name").eq("id", profile.id).maybeSingle();
    if (activeSave.current !== attempt) return;
    if (verifyError?.code === "42501" || (!verifyError && editorRole(persisted, profile.id) !== role)) {
      accessChanged();
      return;
    }
    if (verifyError || !persisted || persisted.editor_revision !== data.revision ||
        stableProfileSnapshot(persisted.onboarding_data) !== stableProfileSnapshot(updatedAnswers) ||
        (persisted.first_name ?? "") !== firstName ||
        (persisted.last_name ?? "") !== lastName) {
      setNotice("Save could not be verified. Your changes may not be stored. Please reload and confirm before leaving.");
      return;
    }
    pendingEdit.current = null;
    // Move the concurrency baseline forward without replacing newer input.
    setProfile(previous => previous ? { ...previous, editor_revision: data.revision, onboarding_data: updatedAnswers } : previous);
    if (generation !== editGeneration.current) {
      setNotice("Earlier changes saved. Save again to keep your newer changes.");
      return;
    }
    setAnswers(updatedAnswers);
    setDirty(false);
    setNotice("Saved and verified. Your answers were read back from your private Playbook profile.");
  }

  if (pending) return <main style={shell} role="status">Loading your profile…</main>;
  if (!profile || !role) return <main style={shell}>
    <div style={{ ...inputStyle, maxWidth: 480, margin: "0 auto" }}>
      <p role="alert">{notice || "Profile unavailable."}</p>
      <button type="button" style={{ ...inputStyle, minHeight: 44 }} onClick={() => {
        setNotice("");
        setPending(true);
        setLoadAttempt(previous => previous + 1);
      }}>Try again</button>
    </div>
  </main>;

  return <main style={shell}>
    <div style={{ maxWidth: 980, margin: "0 auto" }}>
      <button onClick={() => router.push(PLAYBOOK_ROLES[role].osRoute)} style={{ ...inputStyle, width: "auto", marginBottom: 16 }}>← Back to {PLAYBOOK_ROLES[role].osLabel}</button>
      <header style={{ background: "linear-gradient(135deg, #07182e, #183c62)", color: "#fff", borderRadius: 24, padding: "clamp(22px, 4vw, 40px)", marginBottom: 22, boxShadow: "0 20px 54px rgba(4, 18, 39, .20)" }}>
        <p style={{ color: "#fd923d", margin: 0, fontWeight: 800, letterSpacing: 2, fontSize: 12 }}>YOUR PRIVATE PLAYBOOK ACCOUNT</p>
        <h1 style={{ marginBottom: 8, fontSize: "clamp(30px, 5vw, 48px)", lineHeight: 1.1 }}>{PLAYBOOK_ROLES[role].osLabel} · {mode === "athlete" ? "Athlete & Recruiting Profile" : "My Profile"}</h1>
        <p style={{ lineHeight: 1.6, marginBottom: 0 }}>Update the same information you entered during onboarding. Background answers stay private; public visibility is managed separately.</p>
      </header>
      {mode === "standard" && <MyAgreements key={JSON.stringify([profile.id, role, profile.editor_revision])}
        owner={profile.id} role={role} locked={dirty || saving} />}
      {mode === "standard" && role === "brand-partner" && (
        <aside aria-label="Company branding and partner sharing" style={{border:"2px solid #F97316",background:"#FFF7ED",borderRadius:16,padding:20,marginBottom:20,color:"#431407"}}>
          <h2 style={{margin:"0 0 8px",fontSize:22}}>Your company logo and partnership branding</h2>
          <p style={{lineHeight:1.65}}>Your personal profile and your public organization profile are separate. Upload or change your company logo inside Organization Profile, then choose ready-to-share Playbook partner posts. You do not need a logo to create a post.</p>
          <BrandPartnerLogoControl />
          <div style={{display:"flex",gap:12,flexWrap:"wrap",marginTop:14}}>
            <button type="button" onClick={()=>router.push("/brand-partner-os/organization")} style={{background:"#0C2949",color:"#FFF",border:0,borderRadius:10,padding:"13px 16px",fontWeight:850}}>Upload or update company logo</button>
            <button type="button" onClick={()=>router.push("/brand-partner-os/share")} style={{background:"#EA580C",color:"#FFF",border:0,borderRadius:10,padding:"13px 16px",fontWeight:850}}>Create partnership posts</button>
          </div>
        </aside>
      )}
      <AuthorizedAdminAccess />
      {mode === "standard" && (role === "scholar" || role === "scholar-athlete") && (
        <aside style={{ border: "1px solid #fed7aa", background: "#fff7ed", borderRadius: 16, padding: 18, marginBottom: 20 }}>
          <strong>{role === "scholar-athlete" ? "Your Athlete & Recruiting Profile" : "Additional Scholar profile tools"}</strong>
          <p style={{ margin: "8px 0 12px", lineHeight: 1.6 }}>{role === "scholar-athlete" ? "Build your athlete card and recruiting readiness in a focused, modern module. Your entries share the same saved Scholar-Athlete onboarding record." : "Additional Scholar tools are preserved in the existing editor."}</p>
          <button type="button" onClick={() => router.push(role === "scholar-athlete" ? "/profile/athlete" : "/profile/advanced")} style={{ border: 0, borderRadius: 10, padding: "12px 16px", background: "#0f2c4b", color: "#fff", fontWeight: 800, cursor: "pointer" }}>{role === "scholar-athlete" ? "Build my athlete profile →" : "Open advanced profile tools →"}</button>
        </aside>
      )}
      <datalist id="profile-college-options">{ALL_COLLEGE_OPTIONS.map(name => <option key={name} value={name} />)}</datalist>
      <datalist id="profile-career-options">{CAREER_OPTIONS.map(name => <option key={name} value={name} />)}</datalist>
      <datalist id="profile-district-options">{CALIFORNIA_DISTRICTS.map(name => <option key={name} value={name} />)}</datalist>
      <div style={{ display:"flex", justifyContent:"space-between", flexWrap:"wrap", alignItems:"center", gap:12, background:"#fff", padding:16, borderRadius:16, marginBottom:18 }}>
        <strong>{dirty ? "You have unsaved changes" : "Profile loaded from your saved answers"}</strong>
        <button type="button" onClick={() => void save()} disabled={saving || !dirty} style={{ background:"#ea580c", color:"#fff", border:0, padding:"12px 18px", fontWeight:800, borderRadius:10 }}>{saving?"Saving…":"Save & verify now"}</button>
      </div>
      {mode === "standard" && role === "other" && (
        <aside style={{background:"#fff7ed",padding:18,borderRadius:16,marginBottom:18,color:"#071a35"}}>
          <strong>Organization verification documents</strong>
          <p>Saving your profile does not upload documents. Open Community Partner OS to add evidence or check your review.</p>
          <button type="button" disabled={dirty || saving} onClick={() => router.push("/community-partner-os#organization-documents")}
            style={{background:"#0f2c4b",color:"white",border:0,borderRadius:10,padding:"12px 16px",fontWeight:750}}>
            {dirty ? "Save your profile before continuing" : "Open verification documents"}
          </button>
        </aside>
      )}
      {visibleSteps.map(step => {
        const stepFields = fields.filter(field => field.stepId === step.id);
        if (!stepFields.length) return null;
        return <section key={step.id} style={{ background: "#fff", borderRadius: 20, padding: "clamp(18px, 3vw, 28px)", marginBottom: 18, border: "1px solid #e2e8f0", boxShadow: "0 8px 24px rgba(15, 23, 42, .05)" }}>
          <h2 style={{ fontSize: 21, marginTop: 0 }}>{step.title}</h2>
          <p style={{ color: "#475569", fontSize: 14 }}>{step.body}</p>
          {stepFields.map(field => {
            const value = answers[field.key];
            const current = Array.isArray(value) ? value : [];
            return <div key={field.key} style={{ margin: "20px 0" }}>
              <label htmlFor={field.key} style={labelStyle}>{field.label}</label>
              {field.type === "activity-list"
                ? <ActivityProfileField value={value} onChange={entries => update(field.key, entries)} />
                : field.type === "college-list" || field.type === "invite-list"
                ? <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))", gap: 12 }}>
                    {Array.from({ length: field.type === "college-list" ? 10 : 5 }, (_, index) =>
                      <label key={index} style={labelStyle}>
                        {index + 1}. {field.type === "college-list" ? "College" : "Contact email"}
                        <input type={field.type === "invite-list" ? "email" : "text"}
                          list={field.type === "college-list" ? "profile-college-options" : undefined}
                          style={inputStyle} value={typeof current[index] === "string" ? current[index] : ""}
                          onChange={e => {
                            const next = Array.from({ length: field.type === "college-list" ? 10 : 5 }, (_, i) =>
                              typeof current[i] === "string" ? current[i] : "");
                            next[index] = e.target.value;
                            update(field.key, next);
                          }}
                          placeholder={field.placeholder || ""} />
                      </label>)}
                    <p style={{ gridColumn: "1 / -1", color: "#64748b", fontSize: 12 }}>
                      {field.type === "invite-list" ? "Contacts stay private. Saving this list never sends an invitation or creates access." : "Your college preferences are saved privately."}
                    </p>
                  </div>
                : field.type === "sport-position"
                ? <SportPositionField sport={String(answers.primary_sport ?? "")} value={String(value ?? "")} onChange={next => update(field.key, next)} inputStyle={inputStyle} labelStyle={labelStyle} />
                : field.key === "date_of_birth"
                ? <input id={field.key} type="date" style={inputStyle} value={String(value ?? "")} onChange={e => update(field.key, e.target.value)} />
                : field.type === "college" || field.type === "career" || field.type === "district"
                ? <input id={field.key} style={inputStyle} list={field.type === "college" ? "profile-college-options" : field.type === "career" ? "profile-career-options" : "profile-district-options"} value={String(value ?? "")} placeholder={field.placeholder || ""} onChange={e => update(field.key, e.target.value)} />
                : field.type === "textarea"
                ? <textarea id={field.key} rows={4} style={inputStyle} value={String(value ?? "")} onChange={e => update(field.key, e.target.value)} />
                : field.type === "multi-select"
                ? <div style={{ display: "grid", gap: 10 }}>{(field.options || []).map(option =>
                    <label key={option} style={{ display: "flex", gap: 10, alignItems: "center" }}>
                      <input type="checkbox" checked={current.includes(option)}
                        onChange={e => update(field.key, e.target.checked ? [...current, option] : current.filter(v => v !== option))} /> {option}
                    </label>)}</div>
                : field.type === "select"
                ? <select id={field.key} style={inputStyle} value={String(value ?? "")} onChange={e => update(field.key, e.target.value)}>
                    <option value="">Select…</option>{(field.options || []).map(option => <option key={option} value={option}>{option}</option>)}
                  </select>
                : <input id={field.key} style={inputStyle} value={String(value ?? "")}
                    placeholder={field.placeholder || ""} onChange={e => update(field.key, e.target.value)} />}
            </div>;
          })}
        </section>;
      })}
      <p role="status" aria-live="polite" style={{ minHeight: 24 }}>{notice}</p>
      <button onClick={() => void save()} disabled={saving}
        style={{ background: "#ea580c", color: "white", padding: "17px 25px", borderRadius: 14, border: "none", fontWeight: 800, fontSize: 17, width: "100%", cursor: "pointer" }}>
        {saving ? "Saving…" : "Save Changes"}
      </button>
    </div>
  </main>;
}

