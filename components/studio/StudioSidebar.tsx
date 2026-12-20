"use client";

import Link from "next/link";
import {usePathname} from "next/navigation";
import {useState} from "react";
import {studioGroups} from "@/lib/office/studio";
import s from "./StudioShell.module.css";

export default function StudioSidebar(){
  const path=usePathname();
  const [query,setQuery]=useState("");
  const term=query.trim().toLowerCase();
  const groups=studioGroups.map(group=>({...group,tools:group.tools.filter(item=>
    (group.title+" "+item.label).toLowerCase().includes(term))})).filter(group=>group.tools.length);
  return <aside className={s.side}>
    <Link href="/admin">← Back office</Link>
    <label>Studio tools<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Find a tool"/></label>
    <nav aria-label="Studio">
      {!groups.length&&<p>No tools match.</p>}
      {groups.map(group=><details key={group.title+term+path} open={!!term||group.tools.some(item=>item.href===path)}>
        <summary>{group.title}</summary>
        {group.tools.map(({label,href})=><Link key={href} href={href} aria-current={href===path?"page":undefined}>{label}</Link>)}
      </details>)}
    </nav>
  </aside>;
}
