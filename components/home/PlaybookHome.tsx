"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { findGuidance, guideFor, type Guide } from "@/lib/oracle/roleGuide";
import styles from "./PlaybookHome.module.css";

type View = "checking" | "signed-out" | "unavailable" | "setup" | Guide;

export default function PlaybookHome() {
  const [view, setView] = useState<View>("checking");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<ReturnType<typeof findGuidance>>();
  const epoch = useRef(0);
  const deadline = useRef<number | undefined>(undefined);
  const viewer = useRef<string | null>(null);

  const check = useCallback(async (prompt = "") => {
    const ticket = ++epoch.current;
    const current = () => ticket === epoch.current && !document.hidden;
    window.clearTimeout(deadline.current);
    deadline.current = window.setTimeout(() => {
      if (!current()) return;
      // A delayed profile must never reopen a previous account's destinations.
      epoch.current++;
      viewer.current = null;
      setQuestion("");
      setAnswer(undefined);
      setView("unavailable");
    }, 120000);
    try {
      const auth = await supabase.auth.getUser();
      if (!current()) return;
      const id = auth.data.user?.id;
      if (!id) {
        setQuestion("");
        viewer.current = null;
        setView("signed-out");
        return;
      }
      if (auth.error) throw new Error();
      const changed = id !== viewer.current;
      if (changed) setQuestion("");
      viewer.current = id;
      const profile = await supabase.from("profiles")
        .select("id,role,profile_mode,onboarding_completed,is_active")
        .eq("id", id).maybeSingle();
      if (!current()) return;
      if (profile.error || profile.data?.id !== id) throw new Error();
      const guide = guideFor(profile.data);
      if (!guide) {
        setQuestion("");
        setView("setup");
        return;
      }
      setView(guide);
      if (prompt && !changed) setAnswer(findGuidance(guide, prompt));
    } catch {
      if (!current()) return;
      setQuestion("");
      setView("unavailable");
    } finally {
      if (ticket === epoch.current) window.clearTimeout(deadline.current);
    }
  }, []);

  useEffect(() => {
    function invalidate() { epoch.current++; window.clearTimeout(deadline.current); }
    function clear() {
      invalidate();
      viewer.current = null;
      setQuestion("");
      setAnswer(undefined);
      setView("checking");
    }
    function refresh() {
      clear();
      const ticket = epoch.current;
      queueMicrotask(() => {
        if (!document.hidden && ticket === epoch.current) void check();
      });
    }
    const initial = epoch.current;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        clear();
        setView("signed-out");
      } else if (event === "USER_UPDATED" || (event !== "INITIAL_SESSION" && session?.user.id !== viewer.current)) {
        refresh();
      }
    });
    function restore(event: PageTransitionEvent) {
      if (event.persisted) refresh();
    }
    window.addEventListener("pagehide", clear);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", refresh);
    // Subscribe before loading. An intervening auth event supersedes this read.
    queueMicrotask(() => {
      if (initial === epoch.current && !document.hidden) void check();
    });
    return () => {
      invalidate();
      data.subscription.unsubscribe();
      window.removeEventListener("pagehide", clear);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [check]);

  function requestGuidance(prompt = "") {
    if (/\b(invites?|invited|invitations?)\b/i.test(prompt)) setQuestion("");
    setAnswer(undefined);
    setView("checking");
    void check(prompt);
  }

  const guide = typeof view === "object" ? view : null;
  const examples = guide?.learner
    ? ["How do I get my DSR sealed?", "Where are my scholarships?", "What is my next step?", "Who can see my profile?"]
    : ["Where can I read news?", "How do I check messages?", "Can I verify a record?"];
  return (
    <main className={styles.page}>
      <section className={styles.hero}>
        <p>PLAYBOOK HOME</p>
        <h1>Ask Playbook</h1>
        {guide && <Link href={guide.home} prefetch={false}>Back to {guide.label} →</Link>}
      </section>
      <section className={styles.card} aria-label="Role guide">
        <div role="status">
          {view === "checking" && "Checking your account…"}
          {view === "signed-out" && <Link href="/login">Sign in to get guidance for your role</Link>}
          {view === "unavailable" && "We couldn’t check your account. Please try again."}
          {view === "setup" && "We couldn’t confirm an active role. Check your account setup."}
        </div>
        {view === "setup" && <Link href="/start">Check setup</Link>}
        {(view === "setup" || view === "unavailable") &&
          <button type="button" onClick={() => requestGuidance()}>Try again</button>}
        {guide && <>
          <form onSubmit={event => {
            event.preventDefault();
            if (question.trim()) requestGuidance(question.trim());
          }}>
            <label htmlFor="playbook-question">What would you like to find?</label>
            <p id="question-help">This guide uses your role and Playbook’s navigation. Your question stays on this device. Leave out names and private details.</p>
            <input id="playbook-question" aria-describedby="question-help" autoComplete="off"
              value={question} maxLength={240} required onChange={event => {
                setAnswer(undefined);
                setQuestion(event.target.value);
              }} />
            <button disabled={!question.trim()}>Find guidance</button>
          </form>
          <div role="status" aria-atomic="true">
            {answer && <div className={styles.result}>
              <strong>Guidance for {guide.label}</strong>
              <p>{answer.answer}</p>
              <small>Source · Playbook role guide</small>
              <Link href={answer.recordPanel ? "/record#" + answer.recordPanel : answer.source.href} prefetch={false}>Open {answer.source.label} →</Link>
            </div>}
          </div>
          <h2>Try a question</h2>
          {!guide.operator && <button className={styles.example} type="button"
            onClick={() => requestGuidance("Where is my invitation inbox?")}>Where is my invitation inbox?</button>}
          {examples.map(example => <button className={styles.example} key={example} type="button"
            onClick={() => { setQuestion(example); requestGuidance(example); }}>{example}</button>)}
        </>}
      </section>
    </main>
  );
}
