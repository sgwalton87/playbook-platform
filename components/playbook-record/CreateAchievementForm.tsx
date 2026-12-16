"use client";

import { validateDraft, type Draft } from "@/lib/playbook-record/reviewed-achievement";
import { useRef, useState } from "react";
import { createAchievementWithEvidence } from "@/lib/playbook-record/services/achievements";

type Props = {
  profileId: string;
  onSaved?: () => void;
};

export default function CreateAchievementForm({ profileId, onSaved }: Props) {
  return <OwnerForm key={profileId} profileId={profileId} onSaved={onSaved} />;
}

function OwnerForm({ profileId, onSaved }: Props) {
  // Only unconfirmed requests in this draft session. Never persist private fields.
  const uncertain = useRef(new Map<string,string>());
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("academic");
  const [description, setDescription] = useState("");
  const [evidenceTitle, setEvidenceTitle] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [reflection, setReflection] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  const [review, setReview] = useState<{requestId:string; proposed:Draft} | null>(null);
  const [notice, setNotice] = useState("");

  function preview() {
    const proposed = {title:title.trim(),category,description,evidenceTitle,evidenceUrl:evidenceUrl.trim(),reflection};
    const problem = validateDraft(proposed);
    setDone(false);
    setNotice(problem ?? "");
    if (problem) return;
    const prior = uncertain.current.get(JSON.stringify(proposed));
    if (prior) setNotice("This retry uses the same request. Confirm again to check the original save.");
    else if (uncertain.current.size) setNotice("A previous save may have succeeded. This version creates a separate entry. Check your saved achievements before confirming.");
    setReview({requestId:prior ?? crypto.randomUUID(),proposed});
  }

  async function submit() {
    if (!review || saving) return;
    setSaving(true);
    try {
      const result = await createAchievementWithEvidence(profileId,{...review, consent:true});
      uncertain.current.clear();
      setNotice(result === "delayed" ? "Some recommendations could not refresh." : "");
      setReview(null);
      setTitle("");
      setDescription("");
      setEvidenceTitle("");
      setEvidenceUrl("");
      setReflection("");
      setDone(true);
      onSaved?.();
    } catch (err: LegacyValue) {
      uncertain.current.set(JSON.stringify(review.proposed),review.requestId);
      setNotice(err instanceof TypeError ? "Connection lost. Retry this review to avoid a duplicate." : "Save could not be confirmed. Retry this review to avoid a duplicate.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section style={{background:"#fff",border:"1px solid #E2E8F0",borderRadius:20,padding:24}}>
      <p style={{fontFamily:"'Space Mono', monospace",fontSize:10,letterSpacing:"0.14em",textTransform:"uppercase",color:"#64748B",marginBottom:12}}>
        Playbook Record
      </p>

      <h1 style={{fontSize:28,marginBottom:8,color:"#0F172A"}}>
        Add Achievement + Evidence
      </h1>

      <p style={{fontSize:13,color:"#64748B",lineHeight:1.6,marginBottom:18}}>
        Create an achievement, attach evidence, add a reflection, and generate a timeline event.
      </p>

      <div style={{display:"grid",gap:12}}>
        {review ? <div style={{overflowWrap:"anywhere"}}>
          <h2>Review your achievement</h2>
          <p>This entry will be saved to your private Record. Saving does not verify it.</p>
          <dl>{Object.entries({Title:review.proposed.title,Category:review.proposed.category.replaceAll("_"," "),
            Description:review.proposed.description,"Evidence title":review.proposed.evidenceTitle,
            "Evidence link":review.proposed.evidenceUrl,Reflection:review.proposed.reflection})
            .filter(([,value])=>value).map(([label,value])=>
              <div key={label}><dt><strong>{label}</strong></dt><dd style={{margin:0,whiteSpace:"pre-wrap"}}>{value}</dd></div>)}</dl>
          <button style={actionStyle} disabled={saving} onClick={submit}>{saving ? "Saving…" : "Confirm and save achievement"}</button>
          <button style={actionStyle} disabled={saving} onClick={()=>{setReview(null);setNotice("");}}>Edit draft</button>
          <button style={actionStyle} disabled={saving} onClick={()=>{
            uncertain.current.clear();
            setReview(null);setNotice("");setTitle("");setCategory("academic");setDescription("");
            setEvidenceTitle("");setEvidenceUrl("");setReflection("");
          }}>Discard draft</button>
        </div> : <>
        <input aria-label="Achievement title" value={title} onChange={e=>setTitle(e.target.value)} placeholder="Achievement title" style={inputStyle}/>

        <select aria-label="Category" value={category} onChange={e=>setCategory(e.target.value)} style={inputStyle}>
          <option value="academic">Academic</option>
          <option value="athletic">Athletic</option>
          <option value="career">Career</option>
          <option value="service">Service</option>
          <option value="leadership">Leadership</option>
          <option value="financial_literacy">Financial Literacy</option>
          <option value="entrepreneurship">Entrepreneurship</option>
          <option value="creative">Creative</option>
          <option value="civic">Civic</option>
          <option value="personal_growth">Personal Growth</option>
          <option value="other">Other</option>
        </select>

        <textarea aria-label="Description" value={description} onChange={e=>setDescription(e.target.value)} placeholder="Description" rows={3} style={inputStyle}/>

        <input aria-label="Evidence title" value={evidenceTitle} onChange={e=>setEvidenceTitle(e.target.value)} placeholder="Evidence title" style={inputStyle}/>

        <input aria-label="Evidence link" value={evidenceUrl} onChange={e=>setEvidenceUrl(e.target.value)} placeholder="Evidence link or URL" style={inputStyle}/>

        <textarea aria-label="Reflection" value={reflection} onChange={e=>setReflection(e.target.value)} placeholder="Reflection: What did you learn? Why does this matter?" rows={4} style={inputStyle}/>

        <button onClick={preview} style={actionStyle}>Review achievement</button>
        </>}
        {notice && <p role="alert">{notice}</p>}
        {done && <p role="status" style={{fontSize:14,color:"#146145"}}>Achievement saved to the Playbook Record.</p>}
      </div>
    </section>
  );
}

const inputStyle: React.CSSProperties = {
  width:"100%",
  border:"1px solid #E2E8F0",
  borderRadius:12,
  padding:"12px 14px",
  fontSize:14,
  fontFamily:"inherit",
};

const actionStyle: React.CSSProperties = {
  padding:"12px 16px",margin:"5px 4px 5px 0",background:"#102642",color:"white",
  borderRadius:12,fontWeight:700,border:0,cursor:"pointer",minHeight:44,
};
