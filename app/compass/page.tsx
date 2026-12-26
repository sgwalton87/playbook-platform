"use client";

import CompassEvidence from "@/components/compass/CompassEvidence";
import CompassCoreCard from "@/components/compass/CompassCoreCard";
import { RecordOwner } from "@/components/compass/RecordOwner";
import { progressCourses } from "@/lib/compass/progress";
import type { AcademicCourse } from "@/lib/academic-intelligence/types";
import Link from "next/link";
import { useContext, useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

type Panel = "loading" | "error" | {courses:AcademicCourse[]; generatedAt:string};

export default function CompassPage() {
  const owner = useContext(RecordOwner);
  const [panel, setPanel] = useState<Panel>("loading");

  useEffect(() => {
    if (!owner) return;
    let active = true;
    async function sameOwner() {
      const {data, error} = await supabase.auth.getUser();
      if (!active) return false;
      if (error || data.user?.id !== owner?.id) {
        owner?.hide();
        return false;
      }
      return true;
    }
    async function loadRecord() {
      if (!owner || !await sameOwner() || !active) return;
      const {data, error, status} = await supabase.from("ag_progress")
        .select("subject,subject_name,years_completed,years_required")
        .eq("user_id",owner.id);
      if (!active) return;
      if (status === 401 || status === 403 || error?.code === "42501") return owner.hide();
      if (error || !Array.isArray(data)) return setPanel("error");
      if (!await sameOwner() || !active) return;
      setPanel({courses:progressCourses(data), generatedAt:new Date().toISOString()});
    }
    void loadRecord().catch(()=>{if (active) setPanel("error")});
    return () => { active = false; };
  }, [owner]);

  if (!owner) return <p role="status">Check your Record to open Compass.</p>;
  const ready = typeof panel === "object" ? panel : null;
  return (
    <main style={{minHeight:"100vh",background:"#F8F7F4",padding:"clamp(12px,4vw,36px)",overflowWrap:"anywhere"}}>
      <div style={{maxWidth:900,margin:"0 auto"}}>
        {ready && ready.courses.length > 0 && <p>
          Based on your saved A–G progress. Course grades and earned credits are unknown here.
        </p>}
        <CompassCoreCard courses={ready?.courses} dataState={typeof panel === "object" ? "ready" : panel}
          owner={ready ? owner.id : undefined} generatedAt={ready?.generatedAt} />
        {ready && <>
          <CompassEvidence key={owner.id} owner={owner.id} />
          <p><Link href="/application-workspaces?view=request">Ask for application support</Link></p>
        </>}
      </div>
    </main>
  );
}
