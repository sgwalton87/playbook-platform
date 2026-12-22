"use client";

import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabaseClient";

type Schedule = { dueAt: string | null; checkedAt: string };

async function requestSchedule(owner: string, action: string, command: "read" | "schedule" | "clear", dueAt: string | null = null) {
  const { data, error } = await supabase.rpc("compass_deferral", {
    owner_check: owner, target: action, command, defer_until: dueAt,
  });
  const schedule = data as unknown as Schedule;
  if (error || !schedule || !Number.isFinite(Date.parse(schedule.checkedAt)) ||
      (schedule.dueAt !== null && !Number.isFinite(Date.parse(schedule.dueAt)))) {
    throw new Error("Schedule unavailable");
  }
  return schedule;
}

export default function CompassDeferral({ owner, action, title, children }: {
  owner: string; action: string; title: string; children: ReactNode;
}) {
  const [schedule, setSchedule] = useState<Schedule>();
  const [due, setDue] = useState(false);
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    requestSchedule(owner, action, "read").then(result => {
      if (active) setSchedule(result);
    }).catch(() => {
      if (active) setError("Couldn’t check your saved date. Refresh Compass to try again.");
    });
    return () => { active = false; };
  }, [owner, action]);

  useEffect(() => {
    if (!schedule?.dueAt) return;
    const remaining = Date.parse(schedule.dueAt) - Date.parse(schedule.checkedAt);
    // Date.now advances even when the browser throttles the timer.
    const deadline = Date.now() + Math.max(remaining, 0);
    let timer: number;
    function update() {
      window.clearTimeout(timer);
      const wait = deadline - Date.now();
      if (wait <= 0) setDue(true);
      else timer = window.setTimeout(update, Math.min(wait, 60_000));
    }
    update();
    return () => window.clearTimeout(timer);
  }, [schedule]);

  async function save(command: "schedule" | "clear") {
    if (busy) return;
    const value = Date.parse(date);
    if (command === "schedule" && (!Number.isFinite(value) || value <= Date.now())) {
      setError("Choose a future date and time.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await requestSchedule(owner, action, command, command === "schedule" ? new Date(value).toISOString() : null);
      setDue(false);
      setSchedule(result);
      setEditing(false);
    } catch {
      setError("Couldn’t save your date. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const dueAt = schedule?.dueAt;
  const deferred = dueAt && schedule && !due && Date.parse(dueAt) > Date.parse(schedule.checkedAt);
  return <div>
    {deferred
      ? <p role="status">Deferred until {new Date(dueAt).toLocaleString()}.</p>
      : <>{schedule?.dueAt && <p role="status">Ready to revisit.</p>}{children}</>}
    {schedule && (editing ? <form onSubmit={event => { event.preventDefault(); void save("schedule"); }}>
      <label>Revisit {title} at <input type="datetime-local" required value={date} onChange={event => setDate(event.target.value)} /></label>
      <button type="submit" disabled={busy}>Save date</button>
      <button type="button" disabled={busy} onClick={() => { setEditing(false); setError(""); }}>Cancel</button>
    </form> : <>
      <button type="button" disabled={busy} onClick={() => setEditing(true)}>{deferred ? "Change date" : "Defer"}</button>
      {schedule.dueAt && <button type="button" disabled={busy} onClick={() => void save("clear")}>{deferred ? "Resume now" : "Clear date"}</button>}
    </>)}
    {error && <p role="alert">{error}</p>}
  </div>;
}
