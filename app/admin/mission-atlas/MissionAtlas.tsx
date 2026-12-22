"use client";

import { useRef, useState } from "react";
import PlaybookLogo from "@/components/brand/PlaybookLogo";
import { impact, sections, parseSnapshot, type Mission, type Snapshot } from "@/lib/mission-atlas/graph";
import s from "./atlas.module.css";

const github="https://github.com/sgwalton87/playbook-platform";
const num=(id:number)=>String(id).padStart(2,"0");
const options=[[],[2],[14],[2,14]];
const labels=["Current","2 · Permissions","14 · Money & rewards","Both"];
const overview="Big picture";
const register="Evidence register";
type Select=(id:number)=>void;
type Point=[number,number];
const firstNine:Point[]=[[16,10],[50,10],[16,35],[16,60],[84,10],[50,35],[84,53],[84,72],[50,90]];
const ring:Point[]=[[17,17],[50,10],[83,17],[17,50],[83,50],[21,86],[79,86]];

function Flow({missions,focus,choose,hub}:{missions:Mission[];focus:number;choose:Select;hub:boolean}){
  const nodes=hub?[missions[1],...missions.filter(m=>m.needs.includes(2))]:missions.slice(0,9);
  const coordinates:Point[]=hub?[[50,50],...ring]:firstNine;
  if(nodes.length!==coordinates.length) return <p>Use the evidence register to trace this updated plan.</p>;
  return <div className={s.flow}>
    <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
      <defs><marker id="tip" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z" fill="#14665f"/></marker></defs>
      {nodes.map((m,i)=>m.needs.map(n=>{
        const j=nodes.findIndex(other=>other.id===n);
        if(j<0 || (hub && n!==2)) return null;
        const [x,y]=coordinates[j], [a,b]=coordinates[i],dx=a-x,dy=b-y;
        const end=Math.min(15/Math.abs(dx),7.4/Math.abs(dy));
        return <line key={n+"-"+m.id} x1={x} y1={y} x2={a-end*dx} y2={b-end*dy} stroke="#14665f" strokeWidth=".38" markerEnd="url(#tip)"/>;
      }))}
    </svg>
    {nodes.map((m,i)=><button type="button" key={m.id} className={hub&&i===0?s.hub:s.node}
      style={{left:coordinates[i][0]+"%",top:coordinates[i][1]+"%"}} onClick={()=>choose(m.id)}
      aria-pressed={focus===m.id}>
      <span>{num(m.id)}</span>{m.name}
      {hub&&i===0?<small>{nodes.length-1} direct · {impact(missions,[m.id]).downstream} downstream</small>:
        <small>{m.needs.length?"Needs "+m.needs.map(num).join(" + "):"Independent start"}</small>}
    </button>)}
  </div>;
}

function Atlas({data,local}:{data:Snapshot;local:boolean}){
  const {missions}=data;
  const [focus,setFocus]=useState(2);
  const [tab,setTab]=useState(overview);
  const [plan,setPlan]=useState(0);
  const [query,setQuery]=useState("");
  const [filter,setFilter]=useState("All");
  const [trail,setTrail]=useState<number[]>([2]);
  const detail=useRef<HTMLElement>(null);
  const map=useRef<HTMLDivElement>(null);
  const result=impact(missions,options[plan]);
  const current=missions[focus-1];
  const children=missions.filter(m=>m.needs.includes(focus));
  const tabs=[overview,...sections,register];
  function choose(id:number){
    setFocus(id);
    setTrail(old=>old.at(-1)===id?old:[...old.slice(-7),id]);
    detail.current?.focus({preventScroll:true});
    detail.current?.scrollIntoView({block:"nearest"});
  }
  function jump(section:string){
    setTab(section);
    requestAnimationFrame(()=>{map.current?.focus({preventScroll:true});map.current?.scrollIntoView({block:"start"});});
  }
  function link(id:number,brief=false){
    const m=missions[id-1];
    return <button key={id} type="button" className={brief?s.dot:s.link}
      aria-label={"Inspect "+num(id)+" "+m.name} title={m.name} onClick={()=>choose(id)}>
      {num(id)}{!brief&&" "+m.name}</button>;
  }
  const filters=["All","Newly unblocked","Waiting directly","Decision needed","Accepted"];
  const matches=missions.filter(m=>{
    const term=query.trim().toLowerCase().replace(/^#/,"");
    const relevant=/^\d+$/.test(term)?m.id===Number(term):[m.name,m.group,m.owner,m.status,m.section].join(" ").toLowerCase().includes(term);
    return relevant && (filter==="All"||filter===m.status||
      (filter===filters[1]&&result.next.includes(m))||(filter===filters[2]&&result.waiting.includes(m)));
  });
  const groupNames=Array.from(new Set(missions.filter(m=>m.section===tab).map(m=>m.group)));
  return <>
    <header>
      <PlaybookLogo size={70}/>
      <small>Playbook Series Inc. &nbsp; / &nbsp; Compliance &amp; back office</small>
      <h1>Mission dependency atlas</h1>
      <p>{result.accepted.size} of {missions.length} accepted · {local?"Local file · Unverified":"Recorded snapshot"} · {data.asOf} · <a href={github+"/commit/"+data.revision}>{data.revision.slice(0,7)}</a></p>
      <a href="/admin/morning-review">Morning review</a> &nbsp; / &nbsp; <button onClick={()=>window.print()}>Print or save PDF</button>
    </header>
    <section className={s.planner}>
      <small>What-if planner</small><h2>What opens up next?</h2>
      <div className={s.controls}>{labels.map((label,i)=><button key={label} aria-pressed={plan===i}
        onClick={()=>setPlan(i)}>{label}</button>)}</div>
      <div aria-live="polite">
        <dl className={s.metrics}>{["Downstream missions","Direct dependencies","Newly unblocked","Still waiting directly"].map((label,i)=>
          <div key={label}><dt>{label}</dt><dd>{[result.downstream,result.direct.length,result.next.length,result.waiting.length][i]}</dd></div>)}</dl>
        {plan===0?<p>Choose a scenario to compare it with the recorded plan. Counts show the change.</p>:
          <><p><strong>Newly unblocked</strong> {result.next.length?result.next.map(m=>link(m.id)):"None"}</p>
          {result.waiting.length>0&&<details><summary>Remaining dependencies · {result.waiting.length}</summary>
            {result.waiting.map(m=><div key={m.id}>{link(m.id)} needs {result.waitingOn(m).map(id=>link(id,true))} {m.status==="Decision needed"&&"a decision"}</div>)}
          </details>}</>}
      </div>
      <p className={s.note}>Scenarios change this view only. A prerequisite, a passing test and a signed acceptance are separate records.</p>
    </section>
    <div className={s.panel} ref={map} tabIndex={-1}>
      <nav aria-label="Atlas sections">{tabs.map((section,i)=><button key={section} onClick={()=>setTab(section)} aria-pressed={section===tab}>
        {i<5&&<span>{num(i+1)} </span>}{section}</button>)}</nav>
      <div className={s.layout}>
        <section className={s.map}>
          <small>{tab}</small>
          {tab===overview||tab==="Foundations"?<>
            <h2>{tab===overview?"How Playbook’s missions connect":"The first nine missions"}</h2>
            <p>Follow the arrows or the “Needs” labels. Choose a mission to inspect its evidence.</p>
            <Flow missions={missions} focus={focus} choose={choose} hub={tab===overview}/>
            {tab===overview&&<><h3>Other independent starts</h3>{missions.filter(m=>!m.needs.length&&m.id!==2).map(m=>link(m.id))}</>}
          </>:tab===register?<>
            <h2>Evidence by mission</h2>
            <label>Find a mission<input type="search" placeholder="Number, name or team" value={query} onChange={e=>setQuery(e.target.value)}/></label>
            <label>Show<select value={filter} onChange={e=>setFilter(e.target.value)}>{filters.map(x=><option key={x}>{x}</option>)}</select></label>
            <p role="status">{matches.length} of {missions.length} missions</p>
            {matches.map(m=><button className={s.record} key={m.id} onClick={()=>choose(m.id)} aria-pressed={m.id===focus}>
              {num(m.id)} · {m.name}<span>{m.status}</span></button>)}
          </>:<>
            <h2>{tab===sections[1]?"From records to choices":tab===sections[2]?"Support with safeguards":"Where the branches meet"}</h2>
            <p>Each numbered dot opens a prerequisite. Choose a mission name for its record.</p>
            <div className={s.groups}>{groupNames.map(group=><div key={group}>
              <h3>{group}</h3>
              {missions.filter(m=>m.group===group&&m.section===tab).map(m=>
                <div key={m.id} className={s.edge}><div>{m.needs.length?m.needs.map(id=>link(id,true)):"Start"}</div><span aria-hidden>→</span>{link(m.id)}</div>)}
            </div>)}</div>
            {tab===sections[3]&&<><h3>Trace the Founder OS path</h3>
              {[2,3,4,10,42].map((id,i)=><span key={id}>{i>0&&" → "}{link(id,true)}</span>)}
              <p>Founder OS also depends directly on sign-in and recovery.</p></>}
          </>}
        </section>
        <aside ref={detail} tabIndex={-1} aria-label="Selected mission">
          <small>Mission {num(focus)} · {current.status}</small>
          <h2 aria-live="polite">{current.name}</h2>
          <p>{current.owner} · {current.group}</p>
          <h3>Needs first</h3>{current.needs.length?current.needs.map(id=>link(id)):"Independent start"}
          <h3>Leads directly to</h3>{children.length?children.map(m=>link(m.id)):"End of this path"}
          <h3>Recorded evidence</h3><p>{current.evidence}</p>
          {current.receipt&&<a href={github+"/commit/"+current.receipt}>Accepted revision {current.receipt.slice(0,7)}</a>}
          {current.prs.map(n=><div key={n} className={s.sources}>
            <a href={github+"/pull/"+n+"/files"}>#{n} diff</a> · <a href={github+"/pull/"+n+"/checks"}>Checks</a> · <a href={github+"/pull/"+n}>Reviews</a></div>)}
          <h3>Acceptance criteria</h3><p>{current.criteria}</p>
          <h3>Next check</h3><p>{current.next}</p>
          <button className={s.link} onClick={()=>jump(current.section)}>View in {current.section}</button>
          <button className={s.link} onClick={()=>jump(tab)}>Back to map</button>
          {trail.length>1&&<><h3>Recently viewed</h3>{trail.map((id,i)=><span key={i}>{link(id,true)}</span>)}</>}
        </aside>
      </div>
    </div>
  </>;
}

export default function MissionAtlas({snapshot}:{snapshot:Snapshot|null}){
  const [local,setLocal]=useState<Snapshot|null>(null);
  const [error,setError]=useState(false);
  const active=local??snapshot;
  return <main className={s.atlas}>
    {active?<Atlas key={local?"local-"+local.revision:"server"} data={active} local={!!local}/>:<section>
      <h1>Mission dependency atlas</h1><p>The mission plan is unavailable until a platform operator configures a valid snapshot. You can return to Morning Review without selecting a file.</p>
      <a href="/admin/morning-review">Return to Morning Review</a>
    </section>}
    <details open={!active} className={s.importer}>
      <summary>Open a private snapshot</summary>
      <p>Choose a Playbook atlas JSON file. It stays on this device. A local file can’t certify acceptance or update PBOS.</p>
      <input aria-label="Select atlas JSON" type="file" accept=".json" onChange={async e=>{
        const file=e.target.files?.[0];
        if(!file) return;
        e.target.value="";
        let data=null;
        try {if(file.size<=150000) data=parseSnapshot(await file.text());} catch {data=null;}
        setError(!data);
        if(data){setLocal(data);window.scrollTo(0,0);}
      }}/>
      {error&&<p role="alert">Invalid snapshot. The previous view is unchanged.</p>}
      {local&&<button className={s.link} onClick={()=>{setLocal(null);setError(false);}}>Close local file</button>}
    </details>
  </main>;
}
