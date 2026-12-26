"use client";

import { RecordOwner } from "./RecordOwner";
import { useContext, useEffect, useRef, useState } from "react";
import CurrentEvidence from "@/components/playbook-record/CurrentEvidence";
import type { AchievementPage } from "@/lib/playbook-record/achievement-list";

export default function CompassEvidence({ owner }: { owner: string }) {
  const session = useContext(RecordOwner);
  const [page, setPage] = useState<AchievementPage | "loading" | "unavailable">();
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    const clear = () => {
      pending.current?.abort();
      setPage(undefined);
    };
    window.addEventListener("pagehide", clear);
    document.addEventListener("visibilitychange", clear);
    return () => {
      pending.current?.abort();
      window.removeEventListener("pagehide", clear);
      document.removeEventListener("visibilitychange", clear);
    };
  }, [owner]);

  async function read(after?: string) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setPage("loading");
    try {
      const query = after ? "?after=" + encodeURIComponent(after) : "";
      const response = await fetch("/api/record/achievements" + query, {
        cache: "no-store", headers: { "x-record-owner": owner }, signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (session && (response.status === 401 || response.status === 403)) {
        session.hide();
        return;
      }
      if (!response.ok) throw new Error("Record unavailable");
      const result: AchievementPage = await response.json();
      if (!controller.signal.aborted) setPage(result);
    } catch {
      if (!controller.signal.aborted) setPage("unavailable");
    }
  }

  return (
    <section id="compass-record-evidence" tabIndex={-1} aria-label="Evidence for Compass guidance" style={{ marginTop: 20 }}>
      <h2>Achievement evidence</h2>
      {page === "loading" && <p role="status">Checking your Record…</p>}
      {page === "unavailable" && <p role="status">Achievement evidence is unavailable.</p>}
      {typeof page === "object" ? <>
        {!page.items.length && <p>No saved achievements are available.</p>}
        <ul>{page.items.map(item => <li key={item.sourceId}>
          <h3>{item.title}</h3>
          <CurrentEvidence onAccessLost={session?.hide} owner={owner} achievement={item.sourceId} title={item.title} />
        </li>)}</ul>
        {page.next && <button type="button" onClick={() => void read(page.next ?? undefined)}>Next achievements</button>}
        <button type="button" onClick={() => setPage(undefined)}>Hide achievements</button>
      </> : page !== "loading" && <button type="button" onClick={() => void read()}>Review achievement evidence</button>}
    </section>
  );
}
