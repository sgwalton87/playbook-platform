"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {logout} from "@/lib/auth/logout";
import {supabase} from "@/lib/supabaseClient";
import PlaybookLogo from "@/components/brand/PlaybookLogo";
import s from "./office.module.css";
export default function OfficeBar(){
  const [error,setError]=useState("");
  useEffect(()=>{
    if(location.pathname==="/admin" && location.hash==="#brand-verification-documents") location.replace("/admin/verification#brand-verification-documents");
  },[]);
  return <header className={s.bar}>
    <Link href="/admin"><PlaybookLogo size={42}/>Back office</Link>
    <Link href="/admin/verification">Reviews</Link>
    <button type="button" onClick={async()=>{
      const result=await logout(supabase);
      if(result.ok) location.replace("/login"); else setError(result.message);
    }}>Sign out</button>
    {error&&<span role="alert">{error}</span>}
  </header>;
}
