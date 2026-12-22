"use client";

import CurrentEvidence from "./CurrentEvidence";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  achievementExport, matchingAchievements, type AchievementPage, type SavedAchievement,
} from "@/lib/playbook-record/achievement-list";
import styles from "./SavedAchievements.module.css";
import ReviseAchievement from "./ReviseAchievement";

function JsonDownload({ items }: { items: SavedAchievement[] }) {
  const attach = useCallback((link: HTMLAnchorElement | null) => {
    if (!link) return;
    const url = URL.createObjectURL(new Blob([achievementExport(items)], { type: "application/json" }));
    link.href = url;
    return () => URL.revokeObjectURL(url);
  }, [items]);
  return <a className={styles.download} ref={attach} download="playbook-achievements.json">
    Download {items.length} {items.length === 1 ? "achievement" : "achievements"} (JSON)
  </a>;
}

import SectionPdf from "./SectionPdf";
function Download({items}:{items:SavedAchievement[]}) {
  const [showData,setShowData] = useState(false);
  return <>
    <SectionPdf items={items} label={`Download ${items.length} ${items.length===1?"achievement":"achievements"}`}/>
    <details onToggle={event => setShowData(event.currentTarget.open)}>
      <summary>More export options</summary>
      {showData && <JsonDownload items={items}/>}
    </details>
  </>;
}

export default function SavedAchievements({ owner }: { owner: string }) {
  const [items, setItems] = useState<SavedAchievement[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(5);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function read() {
      const rows: SavedAchievement[] = [];
      let cursor: string | null = null;
      do {
        const suffix: string = cursor ? "?after=" + encodeURIComponent(cursor) : "";
        const response = await fetch("/api/record/achievements" + suffix, {
          signal, headers: { "x-record-owner": owner }, cache: "no-store",
        });
        if (!response.ok) throw new Error();
        const page: AchievementPage = await response.json();
        if (signal.aborted) return;
        if (page.version !== 1 || !Array.isArray(page.items) ||
          (page.next !== null && (!page.next || page.next <= (cursor ?? "")))) throw new Error();
        rows.push(...page.items);
        cursor = page.next;
      } while (cursor);
      rows.sort((a,b) => (b.savedAt ?? "").localeCompare(a.savedAt ?? ""));
      setItems(rows);
      setState("ready");
    }
    read().catch(() => { if (!signal.aborted) setState("error"); });
    return () => controller.abort();
  }, [owner, attempt]);

  const matches = useMemo(() => matchingAchievements(items, search), [items, search]);
  return (
    <section className={styles.panel} aria-labelledby="saved-title">
      <h2 id="saved-title">My saved achievements</h2>
      {state === "loading" && <p role="status">Loading achievements…</p>}
      {state === "error" && <>
        <p role="alert">We couldn’t load your full list. Check your sign-in and try again.</p>
        <button onClick={() => { setState("loading"); setAttempt(n => n + 1); }}>Try again</button>
      </>}
      {state === "ready" && (items.length === 0 ?
        <p>Your first saved achievement will appear here.</p> :
        <>
          <label htmlFor="find-achievements">Search by title, category or description</label>
          <input id="find-achievements" type="search" value={search}
            onChange={event => { setSearch(event.target.value); setLimit(5); }} />
          <div className={styles.bar}>
            <span role="status">{matches.length} of {items.length} match</span>
            {search && <button onClick={() => { setSearch(""); setLimit(5); }}>Clear search</button>}
          </div>
          {!matches.length ? <p>Try another search or clear the filter.</p> : <>
            <ul>{matches.slice(0, limit).map(item => (
              <li key={item.sourceId}>
                <div className={styles.bar}>
                  <span>{item.category.replaceAll("_", " ")}</span>
                  {item.savedAt && <time dateTime={item.savedAt}>{new Date(item.savedAt).toLocaleDateString()}</time>}
                </div>
                <h3>{item.title}</h3>
                {item.description && <p>{item.description}</p>}
                <CurrentEvidence owner={owner} achievement={item.sourceId} title={item.title}/>
                <ReviseAchievement item={item} owner={owner} reload={()=>{setState("loading");setAttempt(n=>n+1);}} />
              </li>
            ))}</ul>
            {matches.length > limit && <button onClick={() => setLimit(n => n + 5)}>Show more</button>}
            <p>The download includes all matches. It excludes evidence links and reflections.</p>
            <Download items={matches} />
          </>}
        </>)}
    </section>
  );
}
