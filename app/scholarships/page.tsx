"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PlaybookCard, PlaybookGrid, PlaybookHero, PlaybookMetric, PlaybookMetrics, PlaybookPage, PlaybookPill } from "@/components/ui";

import ScholarshipReview from "@/components/ScholarshipReview";
import type { Listing as Scholarship } from "@/lib/scholar/scholarship-review";
type CatalogResponse={opportunities?:Scholarship[];error?:string};

function applicationHref(item:Scholarship){const query=new URLSearchParams({opportunityId:item.id,opportunityName:item.title,opportunityType:"scholarship"});if(item.deadline)query.set("deadline",item.deadline);return `/application-workspaces?${query.toString()}`;}

export default function ScholarshipsPage(){
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{
   const update=()=>setNow(Date.now());
   const timer=window.setInterval(update,30000);
   window.addEventListener("focus",update);
   return ()=>{window.clearInterval(timer);window.removeEventListener("focus",update);};
 },[]);
 const[items,setItems]=useState<Scholarship[]>([]);const[loading,setLoading]=useState(true);const[error,setError]=useState("");const[query,setQuery]=useState("");
 useEffect(()=>{let active=true;void fetch("/api/marketplace/opportunities",{cache:"no-store"}).then(async response=>{const body=await response.json() as CatalogResponse;if(!response.ok)throw new Error(body.error||"Scholarships could not be loaded.");if(active)setItems((body.opportunities||[]).filter(item=>item.opportunity_type==="scholarship"));}).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:"Scholarships could not be loaded.");}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[]);
 const visible=useMemo(()=>{const needle=query.trim().toLowerCase();return items.filter(item=>!needle||`${item.title} ${item.organization_name} ${item.description} ${(Array.isArray(item.tags)?item.tags:[]).join(" ")}`.toLowerCase().includes(needle));},[items,query]);
 const withDeadlines=items.filter(item=>Boolean(item.deadline)).length;
 return <PlaybookPage>
  <PlaybookHero eyebrow="Academic · Opportunity" title="Scholarship Finder" subtitle="Browse real scholarship listings from Playbook's human-reviewed Opportunity Marketplace. Scholarship discovery uses the same canonical catalog and Application Workspace as every other opportunity type." />
  <PlaybookMetrics><PlaybookMetric label="Published scholarships" value={loading?"…":String(items.length)}/><PlaybookMetric label="With deadlines" value={loading?"…":String(withDeadlines)}/><PlaybookMetric label="Application system" value="Shared Workspace"/></PlaybookMetrics>
  <section style={truth}><PlaybookPill>Canonical Marketplace</PlaybookPill><h2 style={truthTitle}>Real listings only.</h2><p style={truthCopy}>Scholarships appear here only after the same human publication review used by the Opportunity Marketplace. Playbook does not turn AI suggestions into fake scholarship listings.</p></section>
<details><summary>Checklist Before Searching</summary><p><label><input type="checkbox" />Check the official sponsor independently</label></p><p><label><input type="checkbox" />Avoid upfront fees</label></p><p><label><input type="checkbox" />Protect sensitive information</label></p><p>Checks reset on reload</p></details>
  <section style={section}>
   <div style={toolbar}><label style={label}>Search scholarships<input aria-label="Search scholarships" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Scholarship, organization, topic…" style={input}/></label><Link href="/opportunities" style={secondary}>All opportunities →</Link></div>
   {error?<div role="alert" style={alert}>{error}</div>:null}
   <p role="status" aria-live="polite" style={status}>{loading?"Loading published scholarships…":`${visible.length} scholarship${visible.length===1?"":"s"} found.`}</p>
   {loading?<PlaybookCard eyebrow="Scholarships" title="Loading catalog"><p style={copy}>Connecting to the governed Marketplace Opportunity Catalog…</p></PlaybookCard>:visible.length===0?<PlaybookCard eyebrow="Scholarships" title="No published scholarships in this view"><p style={copy}>{items.length?"Try a different search.":"No scholarship listing has completed human publication review yet. Playbook will not fabricate listings to fill this page."}</p></PlaybookCard>:<PlaybookGrid min={340} fitContainer>{visible.map(item=><PlaybookCard key={item.id} eyebrow={item.organization_name} title={item.title}><p style={copy}>{item.description}</p>
   {Array.isArray(item.requirements) && item.requirements.length?<section><h3 style={subhead}>Application materials</h3><ul style={list}>{item.requirements.filter(value=>typeof value==="string").map((value,i)=><li key={i}>{value}</li>)}</ul></section>:null}
   <ScholarshipReview key={JSON.stringify([item.id,item.eligibility,item.published_at])} item={item} now={now} ><Link href={applicationHref(item)} style={{...base,background:"#102a45",color:"white"}}>Start Application Workspace →</Link></ScholarshipReview>
   </PlaybookCard>)}</PlaybookGrid>}
  </section>
 </PlaybookPage>;
}
const truth:React.CSSProperties={maxWidth:1180,margin:"0 auto 24px",padding:"clamp(20px,4vw,32px)",borderRadius:"8px 28px 8px 28px",background:"#081D34",color:"#FFF"};const truthTitle:React.CSSProperties={margin:"10px 0 8px",fontSize:"clamp(24px,4vw,34px)"};const truthCopy:React.CSSProperties={color:"#C9D8E8",lineHeight:1.65};const section:React.CSSProperties={maxWidth:1180,margin:"0 auto 34px"};const toolbar:React.CSSProperties={display:"flex",alignItems:"end",justifyContent:"space-between",gap:12,flexWrap:"wrap",marginBottom:12};const label:React.CSSProperties={display:"grid",gap:6,fontWeight:850,color:"#334155",flex:"1 1 320px"};const input:React.CSSProperties={border:"1px solid #CBD5E1",borderRadius:12,padding:"11px 12px",font:"inherit"};const status:React.CSSProperties={minHeight:24,color:"#475569"};const alert:React.CSSProperties={padding:14,borderRadius:12,background:"#FEF2F2",color:"#991B1B"};const copy:React.CSSProperties={color:"#475569",lineHeight:1.65};const subhead:React.CSSProperties={fontSize:14,color:"#0F172A",marginBottom:4};const list:React.CSSProperties={color:"#475569",lineHeight:1.55,paddingLeft:20};const base:React.CSSProperties={display:"inline-flex",alignItems:"center",borderRadius:999,padding:"10px 14px",fontWeight:900,textDecoration:"none"};const secondary:React.CSSProperties={...base,border:"1px solid #CBD5E1",background:"#FFF",color:"#0F172A"};
