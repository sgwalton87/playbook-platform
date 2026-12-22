"use client";
import Link from "next/link";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import SavedAchievements from "@/components/playbook-record/SavedAchievements";
import SaveMenu from "@/components/playbook-record/SaveMenu";
import SummaryReview from "@/components/playbook-record/SummaryReview";
import CreateAchievementForm from "@/components/playbook-record/CreateAchievementForm";

export default function RecordPage() {
  const [profileId, setProfileId] = useState<string | null>(null);
  const [saved, setSaved] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let generation = 0;
    let current: string | null = null;
    function checkSession() {
      const check = ++generation;
      setLoading(true);
      void supabase.auth.getUser().then(({ data, error }) => {
        if (generation !== check) return;
        current = error ? null : data.user?.id ?? null;
        setProfileId(current);
        setLoading(false);
      }).catch(() => {
        if (generation !== check) return;
        current = null;
        setProfileId(null);
        setLoading(false);
      });
    }
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        generation++;
        current = null;
        setProfileId(null);
        setLoading(false);
      } else if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        if (current && current === session?.user.id) return;
        const ticket = ++generation;
        current = null;
        setProfileId(null);
        setLoading(true);
        queueMicrotask(() => { if (ticket === generation) checkSession(); });
      }
    });
    checkSession();
    return () => { generation++; data.subscription.unsubscribe(); };
  }, []);

  if (loading) return <main style={{padding:40}}>Loading...</main>;

  if (!profileId) {
    return (
      <main style={{padding:40}}>
        <h1>Sign in required</h1>
        <p>You must be signed in to update your Playbook Record.</p>
      </main>
    );
  }

  return (
    <main style={{minHeight:"100vh",background:"#F8F7F4",padding:"36px",fontFamily:"system-ui, sans-serif"}}>
      <div style={{maxWidth:760,margin:"0 auto"}}>
        <SummaryReview key={profileId} owner={profileId} />
        <section aria-labelledby="portable-title" style={{background:"white",padding:20,borderRadius:16,marginBlock:20}}>
          <h2 id="portable-title">Digital Scholar Record™</h2>
          <p>Share an unofficial copy right away. Review your saved summary, accomplishments, activity hours, A–G progress, credentials and badges before sending. Evidence files and private reflections stay out of the PDF.</p>
          <SaveMenu owner={profileId} />
          <p><strong>Official sealed records are not available yet.</strong> They require supervisor verification and final approval from Playbook.</p>
        </section>
        <CreateAchievementForm key={"form-" + profileId} profileId={profileId} onSaved={() => setSaved(n => n + 1)} />
        <SavedAchievements key={profileId + "-" + saved} owner={profileId} />
        <p><Link href="/record/issuer">Review my issuer assignments</Link></p>
      </div>
    </main>
  );
}
