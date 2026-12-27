"use client";

import { INVITATION_INBOX, wantsInvitationInbox, withInviteReturn } from "@/lib/invite-auth";
import { boundedSetup, finishOutcome, recordedSetup, type FinishOutcome } from "@/lib/onboarding/finishOutcome";
import { confirmOnboardingChoice, onboardingChoice, type SafetyChoice } from "@/lib/onboarding/safetyChoice";
import CommunitySafetyAgreement from "@/components/trust/CommunitySafetyAgreement";
import Image from "next/image";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import SportPositionField from "@/components/profile/SportPositionField";
import PlaybookLogo from "@/components/brand/PlaybookLogo";
import { supabase } from "@/lib/supabaseClient";
import { ALL_COLLEGE_OPTIONS, profileSuggestions, CAREER_OPTIONS, ACTIVITY_OPTIONS, CALIFORNIA_DISTRICTS, assertRoleOnboardingCompletionSupported, createInitialOnboardingData, getOnboardingCompletionDestination, getOnboardingCompletionEndpoint, getOnboardingSteps, mapOnboardingToProfilePayload, validateOnboardingStep } from "@/lib/onboarding";
import { normalizeRole } from "@/lib/onboarding/pathwayMap";
import { resolveOnboardingRoleBinding } from "@/lib/onboarding/roleBinding";
import { PLAYBOOK_HERO_VISUALS } from "@/lib/brand-story";
import { PLAYBOOK_ROLES, PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";

export default function StartPage() {
  return (
    <Suspense fallback={<main style={{ padding: 40 }}>Loading Start Here...</main>}>
      <StartPathway />
    </Suspense>
  );
}

function isPublicPathway(value: string) {
  if (!value.trim()) return false;
  try {
    return PUBLIC_ONBOARDING_ROLES.includes(normalizeRole(value));
  } catch {
    return false;
  }
}

function StartPathway() {
  const params = useSearchParams();
  const invited = wantsInvitationInbox(params);
  const requestedRole = params.get("role");
  const first = params.get("first") === "1";
  if (requestedRole !== null && !isPublicPathway(requestedRole)) {
    return <main style={{ padding: 32 }}>
      <p role="alert">This onboarding link doesn’t match a supported pathway.</p>
      <a href="/start">Open my saved pathway</a>
    </main>;
  }
  // Do not render a prior account form while the new role binding is still loading.
  return <StartContent key={JSON.stringify([requestedRole, first, invited])} invited={invited} requestedRole={requestedRole} first={first} />;
}

// A restored draft can still carry the index from the beginning of this session.
// Compare the current navigation position as well as the answers.
function draftKey(answers: Record<string, unknown>, position: number) {
  return JSON.stringify({ ...answers, onboarding_step_index: position });
}

function StartContent({ requestedRole, first, invited }: { invited:boolean; requestedRole: string | null; first: boolean }) {
  const router = useRouter();
  const [user, setUser] = useState<LegacyValue>(null);
  const [profile, setProfile] = useState<LegacyValue>(null);
  const currentStepRef = useRef<HTMLDivElement>(null);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const focusAfterNavigation = useRef(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [form, setForm] = useState<Record<string, LegacyValue>>({});
  const [saving, setSaving] = useState(false);
  const [pendingActivity, setPendingActivity] = useState(false);
  const [paused, setPaused] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [outcome, setOutcome] = useState<FinishOutcome | null>(null);
  const created = outcome !== null;
  const finishRequest = useRef<AbortController | null>(null);
  const [journeyError, setJourneyError] = useState<string | null>(null);
  const [autosaveStatus, setAutosaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autosaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const onboardingLoadedRef = useRef(false);
  const lastSavedFormRef = useRef("");
  const persistRef = useRef<LegacyValue>(null);

  const role = normalizeRole(
    first
      ? requestedRole || profile?.profile_mode || profile?.role
      : profile?.profile_mode || profile?.role || requestedRole
  );
  const steps = getOnboardingSteps(role);
  const step = steps[stepIndex];
  const isLast = stepIndex === steps.length - 1;
  const safetyField = step?.fields.find(field => field.type === "safety-agreement");
  const requiresSafety = Boolean(safetyField);
  const [review, setReview] = useState<SafetyChoice | null>(null);
  const [choiceError, setChoiceError] = useState<"read" | "decision" | null>(null);
  const [choiceAttempt, setChoiceAttempt] = useState(0);
  const [checked, setChecked] = useState(false);
  const owner = user?.id;
  // Keep the first observed account across retries, even before getUser resolves.
  const observedOwner = useRef<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const liveOwner = useRef<string | null>(null);
  const canContinue = () => Boolean(owner && liveOwner.current === owner);
  const current = review && review.owner === owner && review.role === role ? review : null;
  // Confirmation applies only to the exact receipt shown on this visit.
  const [withdrawal, setWithdrawal] = useState<SafetyChoice | null>(null);
  const withdrawing = current?.decision === "accept" && current === withdrawal;
  const safetyBlocked = requiresSafety && (!current || !checked || Boolean(choiceError) || withdrawing);

  useEffect(() => {
    if (!requiresSafety || !owner) return;
    let active = true;
    onboardingChoice(supabase, owner, role).then(result => {
      if (!active) return;
      setChoiceError(null);
      setReview(result);
      setChecked(result.decision === "accept");
    }, () => { if (active) setChoiceError("read"); });
    return () => { active = false; };
  }, [requiresSafety, owner, role, choiceAttempt]);

  // Only an explicit step change should move focus. Restoring a draft,
  // autosaving answers and resizing the progress rail must leave it alone.
  useEffect(() => {
    if (!focusAfterNavigation.current) return;
    focusAfterNavigation.current = false;
    stepHeading.current?.focus();
  }, [stepIndex]);

  useEffect(() => {
    const pill = currentStepRef.current;
    const rail = pill?.parentElement;
    if (!pill || !rail) return;
    // Move only the horizontal step list. Keep the user's page position and focus.
    function revealStep() {
      if (!pill || !rail) return;
      const item = pill.getBoundingClientRect();
      const list = rail.getBoundingClientRect();
      if (item.left < list.left || item.right > list.right) {
        rail.scrollLeft += item.left - list.left - (list.width - item.width) / 2;
      }
    }
    revealStep();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(revealStep);
    observer.observe(rail);
    observer.observe(pill);
    return () => observer.disconnect();
  }, [stepIndex, profile, paused]);

  function reconcileChoice() {
    setWithdrawal(null);
    setReview(null);
    setChecked(false);
    setChoiceError(null);
    setChoiceAttempt(n => n + 1);
  }

  function uncertainChoice() {
    if (!canContinue()) return;
    setReview(null);
    setChecked(false);
    setChoiceError("decision");
  }

  async function declineSafety() {
    if (!current || saving || !canContinue() || current.decision === "decline" ||
        (current.decision === "accept" && !withdrawing)) return;
    setSaving(true);
    setJourneyError(null);
    try {
      const saved = await confirmOnboardingChoice(supabase, current, "decline", canContinue);
      if (!canContinue()) return;
      setChecked(false);
      setReview(saved);
      update("community_safety_agreed", false);
    } catch {
      uncertainChoice();
    } finally {
      setWithdrawal(null);
      setSaving(false);
    }
  }

  const answers = profile?.onboarding_data;
  const collegeOptions = useMemo(
    () => profileSuggestions(ALL_COLLEGE_OPTIONS, answers?.dream_school, answers?.top_schools),
    [answers]
  );
  const careerOptions = useMemo(
    () => profileSuggestions(CAREER_OPTIONS, answers?.ideal_profession),
    [answers]
  );
  const districtOptions = useMemo(
    () => profileSuggestions(CALIFORNIA_DISTRICTS, answers?.school_district),
    [answers]
  );

  useEffect(() => {
    let active = true;
    const request = new AbortController();
    function observe(id: string) {
      if (observedOwner.current && observedOwner.current !== id) {
        endSession();
        return false;
      }
      observedOwner.current = id;
      return true;
    }

    async function load(signal: AbortSignal) {
      onboardingLoadedRef.current = false;
      const { data: u, error: authError } = await supabase.auth.getUser();
      if (!active || signal.aborted) return;
      if (authError && authError.name !== "AuthSessionMissingError") throw authError;
      if (authError || !u.user?.id) {
        endSession();
        return;
      }
      if (!observe(u.user.id)) return;

      const { data: p, error: readError } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", u.user.id)
        .maybeSingle();

      if (!active || signal.aborted) return;
      if (readError) throw readError;
      if (p && p.id !== u.user.id) {
        endSession();
        return;
      }
      const safeProfile = p || {
        id: u.user.id,
        email: u.user.email,
        role,
        profile_mode: role,
      };

      const binding = resolveOnboardingRoleBinding({
        requestedRole,
        profileMode: p?.profile_mode,
        profileRole: p?.role,
      });
      if (!binding.ok) {
        setJourneyError("This account has a different registered pathway. Your saved answers have not been changed.");
        router.replace(withInviteReturn("/login?error=role_mismatch", invited));
        return;
      }
      if (binding.role !== role) {
        router.replace(withInviteReturn(`/start?first=1&role=${encodeURIComponent(binding.role)}`, invited));
        return;
      }

      const onboarding = safeProfile.onboarding_data || {};
      liveOwner.current = u.user.id;
      setUser(u.user);
      setProfile(safeProfile);
      const resume = Number(onboarding.onboarding_step_index);
      const position = Number.isInteger(resume) && resume >= 0 && resume < steps.length ? resume : 0;
      setStepIndex(position);

      const initialForm = createInitialOnboardingData(safeProfile);
      lastSavedFormRef.current = draftKey(initialForm, position);
      setForm(initialForm);
      onboardingLoadedRef.current = true;
    }

    function endSession() {
      if (!active) return;
      active = false;
      request.abort();
      setLoadFailed(false);
      liveOwner.current = null;
      finishRequest.current?.abort();
      onboardingLoadedRef.current = false;
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
      setWithdrawal(null);
      setReview(null);
      setChecked(false);
      setProfile(null);
      setUser(null);
      setForm({});
      setJourneyError("Your session changed. Sign in again to continue.");
      router.replace(withInviteReturn("/login", invited));
    }
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "SIGNED_OUT" || (observedOwner.current && !session?.user.id)) endSession();
      else if (session?.user.id) observe(session.user.id);
    });
    function restore(event: PageTransitionEvent) {
      if (event.persisted) endSession();
    }
    window.addEventListener("pageshow", restore);
    if (active) void boundedSetup(request, load).catch(() => {
      if (!active) return;
      setJourneyError("We couldn’t load your saved progress. Check your connection and try again.");
      setLoadFailed(true);
    });
    return () => {
      active = false;
      request.abort();
      liveOwner.current = null;
      finishRequest.current?.abort();
      data.subscription.unsubscribe();
      window.removeEventListener("pageshow", restore);
    };
  }, [role, router, requestedRole, steps.length, loadAttempt, invited]);

  function update(key: string, value: LegacyValue) {
    setAutosaveStatus("idle");
    setForm((prev) => ({ ...prev, [key]: value, ...(key === "primary_sport" && prev.primary_sport !== value ? { position: "" } : {}) }));
  }

  async function uploadAvatar(file: File) {
    if (!user?.id) return;

    const ext = file.name.split(".").pop() || "jpg";
    const path = `${user.id}/avatar.${ext}`;

    const { error } = await supabase.storage
      .from("avatars")
      .upload(path, file, { upsert: true });

    if (error) {
      alert(error.message);
      return;
    }

    const { data } = supabase.storage.from("avatars").getPublicUrl(path);
    update("avatar_url", data.publicUrl);
    try {
      await persist(false, { avatar_url: data.publicUrl });
      lastSavedFormRef.current = draftKey({ ...form, avatar_url: data.publicUrl }, stepIndex);
      setAutosaveStatus("saved");
    } catch (saveError) {
      setAutosaveStatus("error");
      setJourneyError(saveError instanceof Error ? saveError.message : "Your profile photo could not be linked to your Scholar Record.");
    }
  }

  async function persist(
    complete = false,
    override: Record<string, LegacyValue> = {},
    prepareRoleRecord = complete,
    sourceForm: Record<string, LegacyValue> | null = null
  ) {
    if (!user?.id || !canContinue()) throw new Error("Your profile is not ready to save yet.");

    const nextForm = { ...(sourceForm || form), ...override };

    const topSchools = Array.isArray(nextForm.top_schools)
      ? nextForm.top_schools.filter(Boolean)
      : [];

    const payload = mapOnboardingToProfilePayload({
      userId: user.id,
      role,
      data: requiresSafety && prepareRoleRecord
        ? { ...nextForm, community_safety_agreed: true } : nextForm,
      stepIndex: Number(override.onboarding_step_index ?? stepIndex),
      complete,
    });

    const { error: profileError } = await supabase
      .from("profiles")
      .upsert(payload, { onConflict: "id" });

    if (!canContinue()) throw new Error("Your session changed. Sign in again.");
    if (profileError) {
      throw new Error(`Your onboarding answers could not be saved. ${profileError.message}`);
    }

    if (prepareRoleRecord && role === "scholar-athlete") {
      const graduationYear = Number(nextForm.graduation_year);
      const governingPath = String(nextForm.target_division || "undecided")
        .toLowerCase()
        .replaceAll(" ", "_")
        .replace("ncaa_", "ncaa_");
      const { error: athleteError } = await supabase.from("athlete_profiles").upsert({
        scholar_id: user.id,
        sport: String(nextForm.primary_sport || "Not specified"),
        position: nextForm.position || null,
        graduation_year: Number.isInteger(graduationYear) ? graduationYear : new Date().getFullYear() + 1,
        governing_path: ["ncaa_d1", "ncaa_d2", "ncaa_d3", "naia", "juco"].includes(governingPath) ? governingPath : "undecided",
        highlight_url: nextForm.highlight_link || null,
        target_schools: topSchools,
        updated_at: new Date().toISOString(),
      }, { onConflict: "scholar_id" });
      if (athleteError) throw new Error("Your Scholar-Athlete profile could not be connected. Your onboarding answers remain saved.");
    }

    if (canContinue()) setProfile((prev: LegacyValue) => prev ? { ...prev, ...payload } : prev);
  }

  useEffect(() => {
    persistRef.current = persist;
  });

  useEffect(() => {
    if (!onboardingLoadedRef.current || !user?.id || creating || created) return;

    const serialized = draftKey(form, stepIndex);
    if (serialized === lastSavedFormRef.current) return;

    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    const snapshot = { ...form };
    let currentDraft = true;

    autosaveTimerRef.current = setTimeout(() => {
      // Once queued, this write may replace the previous value on the server.
      // Undoing an edit now requires another write, even if it matches the last read.
      lastSavedFormRef.current = "";
      autosaveQueueRef.current = autosaveQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          if (currentDraft) setAutosaveStatus("saving");
          try {
            await persistRef.current(false, { onboarding_step_index: stepIndex }, false, snapshot);
            if (!currentDraft) return;
            lastSavedFormRef.current = serialized;
            setAutosaveStatus("saved");
          } catch (error) {
            if (!currentDraft) return;
            setAutosaveStatus("error");
            setJourneyError(error instanceof Error ? error.message : "Your onboarding answers could not be autosaved.");
          }
        });
    }, 800);

    return () => {
      currentDraft = false;
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [form, user?.id, stepIndex, creating, created]);

  async function pauseSetup() {
    if (pendingActivity || saving || uploading || creating || created || !canContinue()) return;
    setSaving(true);
    setJourneyError(null);
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    try {
      // Let any earlier draft finish before saving the current screen. Never call
      // the agreement or completion endpoints when leaving setup.
      await autosaveQueueRef.current.catch(() => undefined);
      if (!canContinue()) return;
      setAutosaveStatus("saving");
      await persist(false, { onboarding_step_index: stepIndex });
      if (!canContinue()) return;
      lastSavedFormRef.current = draftKey(form, stepIndex);
      setWithdrawal(null);
      setChecked(false);
      setJourneyError(null);
      setAutosaveStatus("saved");
      setPaused(true);
    } catch {
      if (!canContinue()) return;
      setAutosaveStatus("error");
      setJourneyError("We couldn’t pause setup. Your answers are still here. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function checkSetup() {
    if (!canContinue() || finishRequest.current) return;
    const request = new AbortController();
    finishRequest.current = request;
    setSaving(true);
    try {
      const latest = await boundedSetup<FinishOutcome>(request, async signal => {
        const auth = await supabase.auth.getUser();
        if (signal.aborted || !canContinue() || auth.error || auth.data.user?.id !== owner) return "uncertain";
        const result = await supabase.from("profiles")
          .select("id,role,profile_mode,is_active,onboarding_completed,onboarding_completed_at")
          .eq("id", owner).maybeSingle();
        if (signal.aborted || !canContinue() || result.error) return "uncertain";
        const state = recordedSetup(owner, role, result.data);
        if (state !== "recorded") return state;
        // An old completion timestamp can survive a later withdrawal.
        const choice = await onboardingChoice(supabase, owner, role);
        if (choice.decision !== "accept" || !current?.receipt || choice.receipt !== current.receipt) return "review";
        return "recorded";
      });
      if (canContinue()) setOutcome(latest);
    } catch {
      if (canContinue()) setOutcome("uncertain");
    } finally {
      finishRequest.current = null;
      setSaving(false);
    }
  }

  async function next() {
    if (!canContinue() || created || pendingActivity || uploading || saving || safetyBlocked) return;
    setSaving(true);
    setJourneyError(null);
    let draftSaved = false;

    try {
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      await autosaveQueueRef.current.catch(() => undefined);

      const validationErrors = validateOnboardingStep(step, requiresSafety
        ? { ...form, community_safety_agreed: checked } : form);
      if (isLast && validationErrors.length > 0) {
        alert(validationErrors[0]);
        return;
      }

      let confirmed = current;
      if (requiresSafety && current) {
        try {
          confirmed = await confirmOnboardingChoice(supabase, current, "accept", canContinue);
          if (!canContinue()) return;
          setReview(confirmed);
        } catch {
          uncertainChoice();
          return;
        }
      }
      const destinationStep = Math.min(stepIndex + 1, steps.length - 1);
      await persist(false, {
        onboarding_step_index: destinationStep,
        ...(requiresSafety ? { community_safety_agreed: true } : {}),
      });
      draftSaved = true;
      lastSavedFormRef.current = draftKey(form, destinationStep);
      setAutosaveStatus("saved");

      // Supporter addresses remain private planning data. Invitations require a
      // separate explicit user action in the governed Support Network experience.

      if (isLast) {
        setCreating(true);
        assertRoleOnboardingCompletionSupported(role);
        // Persist final evidence and any role-specific prerequisite record, but
        // leave onboarding completion false until the governed server adapter succeeds.
        // Reuse the confirmation on both writes. Never infer it from saved form JSON.
        await persist(false, {}, true);
        if (!canContinue()) return;
        const destination = getOnboardingCompletionDestination(role);
        const request = new AbortController();
        finishRequest.current = request;
        try {
          const result = await boundedSetup<FinishOutcome>(request, async signal => {
            const response = await fetch(getOnboardingCompletionEndpoint(role), {
              method: "POST", signal,
              headers: {
                "Content-Type": "application/json",
                ...(confirmed?.receipt ? { "X-Playbook-Safety-Receipt": confirmed.receipt } : {}),
              },
              body: JSON.stringify({
                displayName: String(form.full_name || PLAYBOOK_ROLES[role].label),
                goalTitle: String(form.dream_school || form.ideal_profession || "Complete my scholar journey"),
              }),
            });
            if (!response.ok || signal.aborted) return "uncertain";
            return finishOutcome(role, response.status, await response.json());
          });
          if (!canContinue()) return;
          setOutcome(result);
          if (result === "complete") {
            setTimeout(() => {
              if (!canContinue()) return;
              if (invited) router.replace(INVITATION_INBOX);
              else router.replace(destination);
            }, 1500);
          }
        } catch {
          if (canContinue()) setOutcome("uncertain");
        } finally {
          finishRequest.current = null;
          setCreating(false);
        }
        return;
      }

      focusAfterNavigation.current = true;
      setStepIndex(destinationStep);
    } catch (error) {
      setCreating(false);
      setAutosaveStatus(draftSaved ? "saved" : "error");
      const message = error instanceof Error ? error.message : "Your onboarding progress could not be saved.";
      setJourneyError(draftSaved && isLast
        ? "Your profile answers are saved, but profile activation could not finish. " + (message.includes("Missing protected server configuration") ? "The activation service is temporarily unavailable. You can return to your saved answers and try again when service is restored." : message)
        : message);
    } finally {
      setSaving(false);
    }
  }

  if (profile && paused) return <main data-visual-canon="PGDS-001" style={page}>
    <section style={card}>
      <h1 style={heroTitle}>Setup paused</h1>
      <p role="status" style={formBody}>Saved step {stepIndex + 1} of {steps.length} for {PLAYBOOK_ROLES[role].osLabel}. You can close this page and return to Start Here with the same account.</p>
      {requiresSafety && <p>Pausing didn’t submit an agreement. Check your choice when you return.</p>}
      <button type="button" style={primary} autoFocus onClick={() => window.location.reload()}>Resume setup</button>
    </section>
  </main>;

  if (!profile) return <main data-visual-canon="PGDS-001" style={page}>
    {journeyError ? <section style={card}>
      <p role="alert" style={formBody}>{journeyError}</p>
      {loadFailed && <button type="button" style={primary} onClick={() => {
        setLoadFailed(false);
        setJourneyError(null);
        setLoadAttempt(n => n + 1);
      }}>Try loading again</button>}
      <a href={withInviteReturn("/login", invited)} style={{ color: "inherit" }}>Sign in again</a>
    </section> : <p role="status">Preparing your Playbook…</p>}
  </main>;

  if (outcome && outcome !== "complete") {
    const unknown = outcome === "uncertain" || outcome === "mismatch" || outcome === "review" || outcome === "incomplete";
    const notice = {
      uncertain: "Your answers are saved. We couldn’t confirm setup. Checking your status won’t submit them again.",
      mismatch: "Your answers are saved. The response does not match your pathway. Check setup before continuing.",
      review: "Your agreement changed. Review the current decision before continuing.",
      incomplete: "Your answers are saved. Setup is still incomplete. You can check again or return to review your answers.",
      recorded: "Setup was recorded. Your workspace will show which features are available.",
      "pending-pbos-activation": "Your profile is saved. Activation is pending. Some tools may be unavailable.",
      "relationship-gated": "Your profile is saved. Access to another person’s information requires an approved relationship.",
      "authority-pending": "Your profile is saved. Role approval is still pending. Restricted tools remain unavailable.",
    }[outcome];
    return <main data-visual-canon="PGDS-001" style={page}>
      <section style={card}>
        <h1 style={heroTitle}>{PLAYBOOK_ROLES[role].label} setup</h1>
        <p role={unknown ? "alert" : "status"} style={formBody}>{notice}</p>
        <div style={actions}>
          {unknown ? <button type="button" style={primary} disabled={saving} onClick={checkSetup}>
            {saving ? "Checking…" : "Check setup status"}
          </button> : <button type="button" style={primary} onClick={() => {
            if (canContinue()) router.replace(getOnboardingCompletionDestination(role));
          }}>Open my workspace</button>}
          {invited && !unknown && <button type="button" style={secondary} onClick={() => {
            if (canContinue()) router.replace(INVITATION_INBOX);
          }}>Review my invitations</button>}
          {(outcome === "incomplete" || outcome === "review") && <button type="button" style={secondary} disabled={saving}
            onClick={() => { reconcileChoice(); setOutcome(null); }}>{outcome === "review" ? "Review agreement" : "Return to my answers"}</button>}
        </div>
      </section>
    </main>;
  }

  return (
    <main style={page} data-visual-canon="PGDS-001">
      {journeyError && <div role="alert" aria-live="assertive" style={{ margin: 16, padding: 16, border: "1px solid #F87171", borderRadius: 12, color: "#FECACA", background: "#450A0A" }}>{journeyError}</div>}
      {creating && (
        <div style={overlay}>
          <div style={confetti}>✨ 🧭 📚</div>
          <h1 style={overlayTitle}>Creating your {PLAYBOOK_ROLES[role].osLabel} profile…</h1>
          <p style={overlayText}>We are creating your profile...</p>
        </div>
      )}

      {created && (
        <div style={overlay}>
          <div aria-hidden="true" style={confetti}>🎉 ✨ 🏆</div>
          <h1 style={overlayTitle}>Welcome to {PLAYBOOK_ROLES[role].osLabel}!</h1>
          <p style={overlayText}>Your {PLAYBOOK_ROLES[role].osLabel} profile is ready. {invited ? "Opening your invitations…" : "Opening your workspace…"}</p>
        </div>
      )}

      <section style={hero}>
        <div style={heroText}>
          <PlaybookLogo size={108} priority />
          <p style={eyebrow}>Start Here · {PLAYBOOK_ROLES[role].osLabel}</p>
          <h1 style={heroTitle}>Welcome to {PLAYBOOK_ROLES[role].osLabel}.</h1>
          <p style={heroBody}>
            Your answers autosave to your private Playbook profile for this role. Any sharing or public visibility is managed separately.
          </p>
          <p role="status" aria-live="polite" style={{ ...heroBody, fontSize: 13, marginTop: 8 }}>
            {autosaveStatus === "saving" && "Saving your progress…"}
            {autosaveStatus === "saved" && !pendingActivity && "✓ Progress saved"}
            {autosaveStatus === "error" && "Save failed — your answers are still on this screen."}
          </p>
        </div>

        <div style={heroImageWrap}>
          <Image unoptimized width={1200} height={800}
            src={role === "scholar-athlete" ? PLAYBOOK_HERO_VISUALS.athlete.image : PLAYBOOK_HERO_VISUALS.signup.image}
            alt="Scholars building their next play"
            style={heroImage}
          />
        </div>
      </section>

      <section aria-label="Setup steps" style={progressWrap}>
        {steps.map((item, index) => (
          <div key={item.id} ref={index === stepIndex ? currentStepRef : null} aria-current={index === stepIndex ? "step" : undefined} style={stepPill(index === stepIndex)}>
            <span>{index + 1}</span>
            <strong>{item.title.split(".")[0]}</strong>
          </div>
        ))}
      </section>

      <section style={card}>
        <p aria-live="polite" aria-atomic="true" style={formEyebrow}>Step {stepIndex + 1} of {steps.length}</p>
        <h2 ref={stepHeading} tabIndex={-1} style={formTitle}>{step.title}</h2>
        <p style={formBody}>{step.body}</p>

        {step.fields.some(field => field.type === "college" || field.type === "college-list") && (
          <datalist id="college-options">
            {collegeOptions.map((name) => <option key={name} value={name} />)}
          </datalist>
        )}

        {step.fields.some(field => field.type === "career") && (
          <datalist id="career-options">
            {careerOptions.map((name) => <option key={name} value={name} />)}
          </datalist>
        )}

        {step.fields.some(field => field.type === "district") && (
          <datalist id="district-options">
            {districtOptions.map((name) => <option key={name} value={name} />)}
          </datalist>
        )}

        {step.fields.some(field => field.type === "activity-list") && (
          <datalist id="activity-options">
            {ACTIVITY_OPTIONS.map((name) => <option key={name} value={name} />)}
          </datalist>
        )}

        <fieldset disabled={saving || creating || created} style={{...fields, border: 0, padding: 0, marginInline: 0, minWidth: 0}}>
          {step.id === "identity" && (
            <div style={avatarRow}>
              <div style={avatar}>
                {form.avatar_url ? <Image unoptimized width={1200} height={800} src={form.avatar_url} style={avatarImg} alt="" /> : "📸"}
              </div>
              <label style={uploadButton}>
                Upload profile photo
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file || uploading) return;
                    setUploading(true);
                    void uploadAvatar(file).catch(() => {
                      if (canContinue()) setJourneyError("Your photo could not be uploaded. Try again.");
                    }).finally(() => setUploading(false));
                  }}
                />
              </label>
            </div>
          )}

          {requiresSafety && (
            <div style={group}>
              <div style={safetyBox} tabIndex={0} role="region" aria-label="Community safety terms">
                <CommunitySafetyAgreement />
              </div>
              <p style={{overflowWrap:"anywhere"}}>For your {PLAYBOOK_ROLES[role].label} profile. This covers community safety only. Sharing, guardian permission and role approval are separate.</p>
              {choiceError ? <div role="alert">
                <p>{choiceError === "decision"
                  ? "Your decision may have been saved. Check the latest receipt before continuing. Checking won’t submit another decision."
                  : "We couldn’t read your saved choice. Check again to continue."}</p>
                <button type="button" style={secondary} onClick={reconcileChoice}>Check agreement again</button>
              </div> : !current ? <p role="status">Checking your saved choice…</p> : <>
                <p aria-live="polite" style={{overflowWrap:"anywhere"}}>
                  {current.decision === "review" ? "Review this version before continuing. Earlier answers don’t count as agreement." :
                    (current.decision === "accept" ? "Safety agreement accepted" : "Safety agreement declined. Setup paused") +
                    " · " + new Date(current.at!).toLocaleString() + " · Receipt " + current.receipt}
                </p>
                <label style={agreeRow}>
                  <input type="checkbox" checked={checked} disabled={saving || withdrawing}
                    onChange={event => setChecked(event.target.checked)} />
                  <span>{safetyField?.label}</span>
                </label>
                {current.decision === "accept" ? <>
                  <p>Finish checks your saved acceptance. To take a break without changing it, choose Save and pause.</p>
                  <button type="button" style={secondary} aria-expanded={withdrawing}
                    onClick={() => setWithdrawal(withdrawing ? null : current)}>
                    {withdrawing ? "Keep acceptance" : "Withdraw acceptance"}
                  </button>
                  {withdrawing && <>
                    <p id="withdrawal-impact" role="status">Withdrawal records a new decline for community safety and pauses setup.
                      Your earlier receipt stays on file. Sharing permissions stay separate.</p>
                    <button type="button" style={secondary} aria-describedby="withdrawal-impact"
                      onClick={declineSafety}>Confirm withdrawal</button>
                  </>}
                </> : <>
                  <p>Check the box and choose Finish to accept this version. Save and pause leaves your decision unchanged.</p>
                  {current.decision === "review" && <button type="button" style={secondary}
                    onClick={declineSafety}>Decline and pause setup</button>}
                </>}
              </>}
            </div>
          )}
          {step.fields.filter(field => field.type !== "safety-agreement").map((field) => (
            <FieldRenderer
              key={field.key}
              field={field}
              onPendingActivity={setPendingActivity}
              primarySport={form.primary_sport}
              value={form[field.key]}
              onChange={(value: LegacyValue) => update(field.key, value)}
            />
          ))}
        </fieldset>

        {pendingActivity && <p role="status" style={formBody}>This entry isn’t saved yet. Enter the activity name and choose Add Entry, or clear the entry fields before leaving this step.</p>}
        <div style={actions}>
          <button type="button" style={secondary} disabled={pendingActivity || saving || uploading || creating || created}
            onClick={pauseSetup}>{uploading ? "Uploading photo…" : "Save and pause"}</button>
          {stepIndex > 0 && (
            <button style={secondary} disabled={pendingActivity || uploading || saving || creating || created} onClick={() => {
              setAutosaveStatus("idle");
              setWithdrawal(null);
              setReview(null);
              setChecked(false);
              focusAfterNavigation.current = true;
              setStepIndex((i) => i - 1);
            }}>
              Back
            </button>
          )}

          {!requiresSafety && !isLast && <button style={secondary} onClick={() => next()} disabled={pendingActivity || uploading || saving}>
            Skip for now
          </button>}

          <button style={{...primary, ...(safetyBlocked
            ? {background:"#CBD5E1",color:"#334155",cursor:"not-allowed"} : {})}}
            onClick={() => next()} disabled={pendingActivity || uploading || saving || creating || created || safetyBlocked}>
            {saving ? "Saving..." : isLast ? "Finish + Create Profile" : "Next Play →"}
          </button>
        </div>
      </section>
    </main>
  );
}

function FieldRenderer({ field, value, onChange, primarySport, onPendingActivity }: LegacyValue) {
  const [draft, setActivityDraft] = useState({
    activity: "",
    category: "",
    description: "",
    hours: "",
    supervisor: "",
  });
  if (field.type === "sport-position") return <SportPositionField key={primarySport || "no-sport"} sport={String(primarySport || "")} value={String(value || "")} onChange={onChange} inputStyle={input} labelStyle={label} />;
  if (field.type === "textarea") {
    return (
      <label style={label}>
        {field.label}
        <textarea
          value={value || ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          style={{ ...input, minHeight: 120 }}
        />
      </label>
    );
  }


  if (field.key === "approval_contact") {
    const parts = String(value || "").split(" | ");
    const name = parts[0] || "";
    const email = parts[1] || "";
    const phone = parts[2] || "";
    const change = (n: string, e: string, p: string) => onChange([n, e, p].join(" | "));
    return <div style={group}>
      <div style={sectionLabel}>Compliance / approval contact</div>
      <div style={miniGrid}>
        <label style={label}>Contact name<input aria-label="Approval contact name" value={name} onChange={event => change(event.target.value, email, phone)} style={input} /></label>
        <label style={label}>Contact email<input aria-label="Approval contact email" type="email" value={email} onChange={event => change(name, event.target.value, phone)} style={input} /></label>
        <label style={label}>Contact phone (optional)<input aria-label="Approval contact phone" type="tel" value={phone} onChange={event => change(name, email, event.target.value)} style={input} /></label>
      </div>
    </div>;
  }

  if (field.type === "select") {
    return (
      <label style={label}>
        {field.label}
        <select
          value={value || ""}
          onChange={(e) => onChange(e.target.value)}
          style={input}
        >
          <option value="" style={{ color: "#0F172A", background: "#FFFFFF" }}>Choose one...</option>
          {value && !(field.options || []).includes(value) && <option value={value} style={{ color: "#0F172A", background: "#FFFFFF" }}>{value} (saved)</option>}
          {(field.options || []).map((option: string) => (
            <option key={option} value={option} style={{ color: "#0F172A", background: "#FFFFFF" }}>{option}</option>
          ))}
        </select>
      </label>
    );
  }

  if (field.type === "multi-select") {
    const arr = Array.isArray(value) ? value : [];

    return (
      <div style={group}>
        <div style={sectionLabel}>{field.label}</div>
        <div style={chipGrid}>
          {(field.options || []).map((option: string) => {
            const active = arr.includes(option);

            return (
              <button
                key={option}
                type="button"
                onClick={() =>
                  onChange(
                    active
                      ? arr.filter((x: string) => x !== option)
                      : [...arr, option]
                  )
                }
                style={chip(active)}
              >
                {option}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (field.type === "college" || field.type === "career" || field.type === "district") {
    const list =
      field.type === "college"
        ? "college-options"
        : field.type === "career"
          ? "career-options"
          : "district-options";

    return (
      <label style={label}>
        {field.label}
        <input
          list={list}
          value={value || ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          style={input}
        />
      </label>
    );
  }

  if (field.type === "activity-list") {
    // Older drafts include empty slots and plain activity names alongside detailed entries.
    const arr = Array.isArray(value) ? value.filter(Boolean) : [];
    function setDraft(nextDraft: typeof draft) {
      setActivityDraft(nextDraft);
      onPendingActivity(Object.values(nextDraft).some(value => value.trim() !== ""));
    }
    function addActivity() {
      if (!draft.activity.trim()) return;
      onChange([...arr, draft]);
      setDraft({ activity: "", category: "", description: "", hours: "", supervisor: "" });
    }

    return (
      <div style={group}>
        <div style={sectionLabel}>{field.label}</div>

        <div style={miniGrid}>
          <label style={label}>
            Activity
            <input
              list="activity-options"
              value={draft.activity}
              onChange={(e) => setDraft({ ...draft, activity: e.target.value })}
              placeholder="Basketball, robotics, job, volunteering..."
              style={input}
            />
          </label>

          <label style={label}>
            Category
            <select
              value={draft.category}
              onChange={(e) => setDraft({ ...draft, category: e.target.value })}
              style={input}
            >
              <option value="">Choose category...</option>
              {["Sports","Leadership","Arts","Service","Work","STEM","Faith/Community","Family responsibilities","Other"].map((x) => (
                <option key={x} value={x}>{x}</option>
              ))}
            </select>
          </label>

          <label style={label}>
            Hours
            <input
              value={draft.hours}
              onChange={(e) => setDraft({ ...draft, hours: e.target.value })}
              placeholder="ex: 25"
              style={input}
            />
          </label>

          <label style={label}>
            Mentor / Supervisor
            <input
              value={draft.supervisor}
              onChange={(e) => setDraft({ ...draft, supervisor: e.target.value })}
              placeholder="Coach, teacher, manager..."
              style={input}
            />
          </label>
        </div>

        <label style={label}>
          Description
          <textarea
            value={draft.description}
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            placeholder="What did you do? What did you learn?"
            style={{ ...input, minHeight: 90 }}
          />
        </label>

        <button type="button" style={primary} disabled={!draft.activity.trim()} onClick={addActivity}>
          Add Entry
        </button>

        <div style={summaryList}>
          {arr.length === 0 ? (
            <p style={{ color: "#64748B", margin: 0 }}>No activity entries added yet.</p>
          ) : (
            arr.map((item: LegacyValue, i: number) => (
              <div key={`${item.activity}-${i}`} style={summaryItem}>
                <div>
                  <strong>{typeof item === "string" ? item : item.activity}</strong>
                  <div style={{ color: "#64748B", fontSize: 13 }}>
                    {item.category || "Uncategorized"} · {item.hours || "0"} hours · {item.supervisor || "No supervisor listed"}
                  </div>
                  {item.description && <p style={{ margin: "6px 0 0", color: "#475569" }}>{item.description}</p>}
                </div>
                <button
                  type="button"
                  style={removeButton}
                  onClick={() => onChange(arr.filter((_: LegacyValue, index: number) => index !== i))}
                >
                  Remove
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (field.type === "college-list" || field.type === "invite-list") {
    const length = field.type === "college-list" ? 10 : 5;
    const list = field.type === "college-list" ? "college-options" : undefined;
    const arr = Array.isArray(value) ? value : Array(length).fill("");

    return (
      <div style={group}>
        <div style={sectionLabel}>{field.label}</div>
        <div style={miniGrid}>
          {Array.from({ length }).map((_, i) => (
            <input
              key={i}
              list={list}
              type={field.type === "invite-list" ? "email" : "text"}
              value={arr[i] || ""}
              onChange={(e) => {
                const next = [...arr];
                next[i] = e.target.value;
                onChange(next);
              }}
              placeholder={`${i + 1}. ${field.placeholder}`}
              style={input}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <label style={label}>
      {field.label}
      <input
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={field.placeholder}
        style={input}
      />
    </label>
  );
}

const page: React.CSSProperties = { minHeight: "100vh", background: "radial-gradient(circle at 82% 10%,rgba(255,91,31,.18),transparent 26%),linear-gradient(135deg,#06172D,#081D38 58%,#031023)", color: "#FFFFFF", overflowWrap: "anywhere", padding: "clamp(12px,4vw,24px) clamp(12px,4vw,24px) calc(130px + env(safe-area-inset-bottom))" };
const hero: React.CSSProperties = { maxWidth: 1280, margin: "0 auto 22px", display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,340px),1fr))", background: "#0F172A", borderRadius: 34, overflow: "hidden" };
const heroText: React.CSSProperties = { padding: "clamp(26px,4vw,52px)", display: "flex", flexDirection: "column", justifyContent: "center" };
const heroImageWrap: React.CSSProperties = { minHeight: 330 };
const heroImage: React.CSSProperties = { width: "100%", height: "100%", objectFit: "cover", display: "block" };
const eyebrow: React.CSSProperties = { marginTop: 18, fontFamily: "'Space Mono', monospace", fontSize: 11, fontWeight: 900, letterSpacing: ".18em", textTransform: "uppercase", color: "#F97316" };
const heroTitle: React.CSSProperties = { fontFamily: "'Anton', sans-serif", fontSize: "clamp(38px,5.5vw,68px)", lineHeight: .92, color: "#F8F7F4", textTransform: "uppercase", margin: "10px 0 18px" };
const heroBody: React.CSSProperties = { fontSize: 19, lineHeight: 1.45, color: "rgba(248,247,244,.76)", fontWeight: 700 };
const progressWrap: React.CSSProperties = { maxWidth: 1280, margin: "0 auto 22px", display: "flex", gap: 10, overflowX: "auto" };
const stepPill = (active: boolean): React.CSSProperties => ({ border: active ? "1px solid #F97316" : "1px solid #E2E8F0", background: active ? "#FFF7ED" : "#FFFFFF", color: "#0F172A", borderRadius: 999, padding: "10px 14px", display: "flex", gap: 8, alignItems: "center", flexShrink: 0, maxWidth: "100%", boxSizing: "border-box" });
const card: React.CSSProperties = { maxWidth: 920, margin: "0 auto", background: "rgba(4,18,39,.92)", border: "1px solid rgba(255,255,255,.16)", borderRadius: "28px 8px 28px 8px", padding: "clamp(28px,5vw,58px)", boxShadow: "0 30px 80px rgba(0,0,0,.3)" };
const formEyebrow: React.CSSProperties = { fontFamily: "'Space Mono', monospace", fontSize: 10, fontWeight: 900, letterSpacing: ".16em", textTransform: "uppercase", color: "#F97316", margin: 0 };
const formTitle: React.CSSProperties = { fontSize: "clamp(34px,5vw,58px)", lineHeight: 1, margin: "8px 0" };
const formBody: React.CSSProperties = { fontSize: 19, color: "#B8C8DA", lineHeight: 1.5 };
const fields: React.CSSProperties = { display: "grid", gap: 16, marginTop: 18 };
const label: React.CSSProperties = { display: "grid", gap: 8, fontWeight: 900 };
const input: React.CSSProperties = { border: "1px solid rgba(255,255,255,.22)", borderRadius: 14, padding: "15px 18px", fontSize: 18, width: "100%", background:"rgba(255,255,255,.08)", color:"#FFFFFF" };
const actions: React.CSSProperties = { display: "flex", gap: 12, flexWrap: "wrap", marginTop: 24 };
const primary: React.CSSProperties = { border: "none", borderRadius: 999, background: "#B44108", color: "#FFFFFF", padding: "15px 24px", fontWeight: 950, cursor: "pointer" };
const secondary: React.CSSProperties = { border: "1px solid #CBD5E1", borderRadius: 999, background: "#FFFFFF", color: "#0F172A", padding: "15px 22px", fontWeight: 950, cursor: "pointer" };
const group: React.CSSProperties = { display: "grid", gap: 10 };
const sectionLabel: React.CSSProperties = { fontFamily: "'Space Mono', monospace", fontSize: 10, fontWeight: 900, letterSpacing: ".14em", color: "#64748B", textTransform: "uppercase" };
const miniGrid: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", gap: 10 };
const chipGrid: React.CSSProperties = { display: "flex", flexWrap: "wrap", gap: 8 };
const chip = (active: boolean): React.CSSProperties => ({ border: active ? "1px solid #F97316" : "1px solid #CBD5E1", background: active ? "#FFF7ED" : "#FFFFFF", color: active ? "#F97316" : "#0F172A", borderRadius: 999, padding: "10px 14px", fontWeight: 900, cursor: "pointer" });
const avatarRow: React.CSSProperties = { display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" };
const avatar: React.CSSProperties = { width: 86, height: 86, borderRadius: 999, background: "#E2E8F0", display: "grid", placeItems: "center", overflow: "hidden", fontSize: 28 };
const avatarImg: React.CSSProperties = { width: "100%", height: "100%", objectFit: "cover" };
const uploadButton: React.CSSProperties = { border: "1px solid #CBD5E1", borderRadius: 999, padding: "12px 18px", fontWeight: 950, cursor: "pointer" };
const overlay: React.CSSProperties = { position: "fixed", inset: 0, zIndex: 9999, background: "rgba(15,23,42,.94)", color: "#F8F7F4", display: "grid", placeItems: "center", textAlign: "center", padding: 24 };
const overlayTitle: React.CSSProperties = { fontFamily: "'Anton', sans-serif", fontSize: "clamp(28px,7vw,66px)", lineHeight: 1.08, overflowWrap: "anywhere", maxWidth: "min(90vw,800px)", textTransform: "uppercase", margin: 0 };
const overlayText: React.CSSProperties = { fontSize: 22, color: "rgba(248,247,244,.75)" };
const confetti: React.CSSProperties = { fontSize: "clamp(22px,6vw,38px)", marginBottom: 16, maxWidth: "100%", overflow: "hidden" };

const summaryList: React.CSSProperties = {
  display: "grid",
  gap: 10,
  marginTop: 10,
};

const summaryItem: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: 12,
  border: "1px solid #E2E8F0",
  borderRadius: 14,
  padding: "12px 14px",
  background: "#F8FAFC",
  fontWeight: 900,
};

const removeButton: React.CSSProperties = {
  border: "none",
  background: "transparent",
  color: "#F97316",
  fontWeight: 950,
  cursor: "pointer",
};

const safetyBox: React.CSSProperties = {
  maxHeight: 360,
  overflowY: "auto",
  border: "1px solid #CBD5E1",
  borderRadius: 20,
  padding: 20,
  background: "#F8FAFC",
  color: "#334155",
  lineHeight: 1.55,
};

const agreeRow: React.CSSProperties = {
  color: "#17263A",
  display: "flex",
  gap: 12,
  alignItems: "center",
  fontSize: 18,
  fontWeight: 950,
  background: "#FFF7ED",
  border: "1px solid #FED7AA",
  borderRadius: 18,
  padding: 16,
};
