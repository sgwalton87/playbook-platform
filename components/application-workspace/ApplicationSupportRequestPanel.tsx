"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type Workspace = { id: string; opportunity_name: string; status: string; deadline?: string | null };
type Relationship = { id: string; supporter_name?: string | null; supporter_email: string; relationship: string };
type SupportContext = { writesAvailable?: boolean; workspaces: Workspace[]; relationships: Relationship[]; categories: string[] };

async function fetchSupportContext(): Promise<SupportContext> {
  const response = await fetch("/api/pbos/application-support", { cache: "no-store" });
  const result = await response.json() as SupportContext & { error?: string };
  if (!response.ok) throw new Error(result.error ?? "Support options could not be loaded.");
  return result;
}

export default function ApplicationSupportRequestPanel() {
  const [session, setSession] = useState(0);
  return <SupportRequestForm key={session} onRestart={() => setSession(value => value + 1)} />;
}

function SupportRequestForm({ onRestart }: { onRestart: () => void }) {
  const [context, setContext] = useState<SupportContext>({ workspaces: [], relationships: [], categories: [] });
  const [workspaceId, setWorkspaceId] = useState(""); const [relationshipId, setRelationshipId] = useState("");
  const [category, setCategory] = useState(""); const [summary, setSummary] = useState("");
  const [loading, setLoading] = useState(true); const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState("Loading your application support options…"); const [error, setError] = useState("");

  const [attempt, setAttempt] = useState(0);
  const [review, setReview] = useState(false);
  const [receipt, setReceipt] = useState("");
  const [unconfirmed, setUnconfirmed] = useState(false);
  const pending = useRef(false);
  const retry = useRef<{key:string; id:string} | null>(null);

  useEffect(() => {
    let active = true;
    void fetchSupportContext().then(result => {
      if (!active) return;
      setContext(result);
      setStatus("");
    }).catch(() => {
      if (!active) return;
      setError("We couldn’t load support options. Sign in and try again.");
      setStatus("");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt]);

  const workspace = context.workspaces.find(item => item.id === workspaceId);
  const supporter = context.relationships.find(item => item.id === relationshipId);
  const ready = workspace && supporter && context.categories.includes(category) && summary.trim().length >= 3;

  async function send() {
    if (!ready || !review || pending.current) return;
    pending.current = true;
    setError("");
    setSubmitting(true);
    setStatus("Sending request…");
    try {
      const payload = { workspaceId, relationshipId, category, summary:summary.trim() };
      const key = JSON.stringify(payload);
      if (retry.current?.key !== key) retry.current = { key, id:crypto.randomUUID() };
      const response = await fetch("/api/pbos/application-support", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...payload, requestId:retry.current.id }),
      });
      setStatus("");
      if ([401,403].includes(response.status)) {
        setReview(false);
        setContext({workspaces:[],relationships:[],categories:[]});
        setSummary(""); setRelationshipId(""); setWorkspaceId(""); setCategory("");
        retry.current = null;
        setError("Access changed. Sign in and reload your support options.");
        return;
      }
      const result = await response.json();
      if (!response.ok || !result.ok || !result.request?.requestId) throw Error();
      if (response.status === 202) {
        setUnconfirmed(true);
        setError("Your request is recorded, but delivery is unconfirmed. Check status using the same reference.");
        setStatus("Reference " + result.request.requestId);
        return;
      }
      setUnconfirmed(false);
      setReceipt(result.request.requestId);
      setSummary("");
      setReview(false);
      retry.current = null;
    } catch {
      setStatus("");
      setError("We couldn’t confirm delivery. Retry this same request to avoid creating a duplicate.");
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  }

  return <section aria-labelledby="application-support-heading" style={{marginTop:20,borderRadius:20,padding:"clamp(16px,4vw,28px)",background:"white",color:"#10233d",overflowWrap:"anywhere"}}>
    <h2 id="application-support-heading">{receipt ? "Request sent" : review ? "Review your request" : "Ask for application help"}</h2>
    {status && <p role="status">{status}</p>}
    {error && <p role="alert">{error}</p>}
    {receipt ? <>
      <p role="status">Request recorded for {supporter?.supporter_name || supporter?.supporter_email}. Reference {receipt}</p>
      <div style={{display:"flex",alignItems:"center",flexWrap:"wrap",gap:12}}>
        <button type="button" style={primary} onClick={onRestart}>Start another request</button>
        <Link href="/application-workspaces">View application workspaces</Link>
      </div>
    </> : !loading && (review && workspace && supporter ? <>
      <p><strong>To</strong> {supporter.supporter_name} ({supporter.supporter_email})</p>
      <p><strong>Application</strong> {workspace.opportunity_name}</p>
      <p><strong>Category</strong> {category.replaceAll("_"," ")}</p>
      <p style={{whiteSpace:"pre-wrap"}}>{summary.trim()}</p>
      <p>Sending creates a support task for this application. No documents are attached.</p>
      <div style={{display:"flex",flexWrap:"wrap",gap:12}}>
        <button type="button" disabled={submitting || unconfirmed} onClick={()=>{setReview(false);setError("");}}>Edit request</button>
        {!unconfirmed && !error && <button type="button" disabled={submitting} onClick={onRestart}>Cancel request</button>}
        <button type="button" style={primary} disabled={submitting} onClick={()=>void send()}>{submitting?"Checking request…":unconfirmed?"Check status":error?"Retry request":"Send request"}</button>
      </div>
    </> : error ? <button type="button" onClick={()=>{setLoading(true);setError("");setAttempt(n=>n+1);}}>Reload support options</button>
      : context.writesAvailable === false ? <p role="status">Sending support requests is temporarily unavailable. <Link href="/network-intelligence">Review your support network</Link></p>
      : !context.workspaces.length ? <><p>First, add the opportunity you want help with. Then choose a supporter and review your request. Creating a workspace won’t send a message.</p><p><Link href="/application-workspaces#new-application">Create an application workspace</Link></p></>
      : !context.relationships.length ? <p>No active supporter can receive tasks. <Link href="/support-network">Review your connections</Link></p>
      : <form onSubmit={event=>{event.preventDefault();if(ready)setReview(true);}} style={{display:"grid",gap:18,minWidth:0,gridTemplateColumns:"minmax(0,1fr)"}}>
        <p>Only supporters with task permission appear here. You’ll review the request before sending.</p>
        <label>Application workspace<select style={field} value={workspaceId} onChange={e=>setWorkspaceId(e.target.value)} required>
          <option value="">Choose an application</option>
          {context.workspaces.map(item=><option key={item.id} value={item.id}>{item.opportunity_name}</option>)}
        </select></label>
        <label>Authorized supporter<select style={field} value={relationshipId} onChange={e=>setRelationshipId(e.target.value)} required>
          <option value="">Choose a supporter</option>
          {context.relationships.map(item=><option key={item.id} value={item.id}>{item.supporter_name || item.supporter_email} — {item.relationship.replaceAll("_"," ")}</option>)}
        </select></label>
        <label>Support category<select style={field} value={category} onChange={e=>setCategory(e.target.value)} required>
          <option value="">Choose a category</option>
          {context.categories.map(item=><option key={item} value={item}>{item.replaceAll("_"," ")}</option>)}
        </select></label>
        <label>What support do you need?<textarea style={field} value={summary} onChange={e=>setSummary(e.target.value)} minLength={3} maxLength={500} required rows={4}/></label>
        {summary && summary.trim().length<3 && <small role="alert">Enter at least three characters.</small>}
        <button style={primary} type="submit" disabled={!ready}>Review request</button>
      </form>)}
  </section>;
}
const field: React.CSSProperties = {display:"block",width:"100%",boxSizing:"border-box",fontSize:16,padding:12,marginTop:6,borderRadius:10,border:"1px solid #66758a",background:"white",color:"#10233d"};
const primary: React.CSSProperties = {background:"#10233d",color:"white",padding:12,borderRadius:12,minHeight:44,fontWeight:700};
