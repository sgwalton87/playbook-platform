"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { LEARNER_ROLES } from "@/lib/auth/learner-authority";
import { PLAYBOOK_ROLES, requirePlaybookRole, type PlaybookRole } from "@/lib/roles/registry";
import { supabase } from "@/lib/supabaseClient";

type Access = "checking" | "unavailable" | "onboarding" | "allowed" | { role: PlaybookRole };

// SessionGuard remounts this boundary on identity or route changes.
// API and database authorization remain independent of this presentation check.
export default function LearnerScreen({ owner, children }: {owner: string; children: ReactNode}) {
  const [access, setAccess] = useState<Access>("checking");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    async function check() {
      try {
        const { data, error } = await supabase.from("profiles")
          .select("role,profile_mode,onboarding_completed").eq("id", owner).maybeSingle();
        if (!current) return;
        if (error || !data) { setAccess("unavailable"); return; }
        const role = requirePlaybookRole(data.profile_mode ?? data.role);
        if (!LEARNER_ROLES.some(learner => learner === role)) { setAccess({role}); return; }
        setAccess(data.onboarding_completed === true ? "allowed" : "onboarding");
      } catch { if (current) setAccess("unavailable"); }
    }
    void check();
    return () => { current = false; };
  }, [owner, attempt]);

  if (access === "checking") return <main role="status">Checking access to your learning record…</main>;
  if (access === "allowed") return <>{children}</>;
  return <main style={{maxWidth:620,margin:"32px auto",padding:24,background:"#fff",color:"#112743",borderRadius:16}}>
    {access === "unavailable" ? <>
      <h1>We couldn’t check your role</h1>
      <p role="alert">Your record is hidden until Playbook can confirm your access.</p>
      <button type="button" onClick={()=>{setAccess("checking");setAttempt(n=>n+1);}}>Try again</button>
    </> : access === "onboarding" ? <>
      <h1>Finish setting up your learner profile</h1>
      <Link href="/start">Continue onboarding</Link>
    </> : <>
      <h1>This page is for learner accounts</h1>
      <p>You’re signed in to {PLAYBOOK_ROLES[access.role].osLabel}. Personal records and transcripts belong to learners.</p>
      <p><Link href={PLAYBOOK_ROLES[access.role].osRoute}>Return to {PLAYBOOK_ROLES[access.role].osLabel}</Link></p>
    </>}
    <p><Link href="/record/issuer">Review my issuer assignments</Link></p>
  </main>;
}
