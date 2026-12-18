"use client";

import { useEffect, useState } from "react";
import { PlaybookCard, PlaybookHero, PlaybookPage } from "@/components/ui";
import type { ScholarshipEvidence } from "@/lib/scholar/scholarship-evidence";
import { supabase } from "@/lib/supabaseClient";

type EvidenceView =
  | { status: "loading" | "signed-out" | "unavailable" }
  | { status: "ready"; evidence: ScholarshipEvidence };

export default function ScholarshipEvidencePage() {
  const [view, setView] = useState<EvidenceView>({ status: "loading" });

  useEffect(() => {
    let pending: AbortController | undefined;
    let active = true;

    function refresh() {
      if (!active) return;
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      setView({ status: "loading" });

      void (async () => {
        try {
          const { data, error } = await supabase.auth.getUser();
          if (controller.signal.aborted) return;
          if (error || !data.user) {
            setView({ status: "signed-out" });
            return;
          }

          const response = await fetch("/api/scholarships/evidence", {
            cache: "no-store",
            headers: { "x-record-owner": data.user.id },
            signal: controller.signal,
          });
          if (!response.ok) {
            if (!controller.signal.aborted) setView({ status: response.status === 401 ? "signed-out" : "unavailable" });
            return;
          }
          const evidence: ScholarshipEvidence = await response.json();
          if (!controller.signal.aborted) setView({ status: "ready", evidence });
        } catch {
          if (!controller.signal.aborted) setView({ status: "unavailable" });
        }
      })();
    }

    const { data } = supabase.auth.onAuthStateChange(event => {
      if (event === "SIGNED_OUT") {
        pending?.abort();
        setView({ status: "signed-out" });
      } else if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        pending?.abort();
        setView({ status: "loading" });
        queueMicrotask(refresh);
      }
    });

    refresh();
    window.addEventListener("pageshow", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      pending?.abort();
      data.subscription.unsubscribe();
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  return (
    <PlaybookPage>
      <PlaybookHero
        eyebrow="Scholarship Finder"
        title="My scholarship evidence"
        subtitle="Review your private Scholar Record evidence. This view does not submit an application or determine eligibility."
      />
      {view.status === "loading" && <p role="status">Loading your evidence…</p>}
      {view.status === "signed-out" && <p role="status">Sign in with your Scholar account to view your evidence.</p>}
      {view.status === "unavailable" && <p role="alert">Your evidence is unavailable. Check your Scholar account and reload to retry.</p>}
      {view.status === "ready" && (
        <>
          <PlaybookCard title="Academic evidence">
            <dl>
              <dt>Grade level</dt><dd>{view.evidence.gradeLevel ?? "Unknown"}</dd>
              <dt>Reported GPA</dt><dd>{view.evidence.reportedGpa ?? "Unknown"}</dd>
            </dl>
          </PlaybookCard>
          <PlaybookCard title="Credentials and activities">
            {([
              ["Credentials", view.evidence.credentials],
              ["Badges", view.evidence.badges],
              ["Leadership", view.evidence.leadership],
              ["Service", view.evidence.service],
            ] as const).map(([title, labels]) => (
              <section key={title}>
                <h3>{title}</h3>
                {labels.length ? <ul>{labels.map((label, index) => <li key={`${index}-${label}`}>{label}</li>)}</ul> : <p>None recorded.</p>}
              </section>
            ))}
          </PlaybookCard>
        </>
      )}
    </PlaybookPage>
  );
}
