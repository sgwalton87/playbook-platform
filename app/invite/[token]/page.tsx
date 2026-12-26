"use client";

import { supabase } from "@/lib/supabaseClient";
import {
  buildInviteLoginPath,
  buildInviteSignupPath,
  INVITE_TOKEN_STORAGE_KEY,
} from "@/lib/invite-auth";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { boundedSetup } from "@/lib/onboarding/finishOutcome";
import { confirmsDecision, type Decision } from "@/lib/invitations/decision";

export default function InviteAcceptPage() {
  const {token} = useParams<{token:string}>();
  return <Review key={token} token={token}/>;
}

function remember(token:string) {
  try { window.localStorage.setItem(INVITE_TOKEN_STORAGE_KEY,token); }
  catch { /* The sign-in URL also carries the invitation. */ }
}

function Review({token}:{token:string}) {
  const router=useRouter();
  const [loading,setLoading]=useState(false);
  const [message,setMessage]=useState("");
  const [failed,setFailed]=useState(false);
  const pending=useRef<AbortController | null>(null);
  useEffect(()=>()=>{pending.current?.abort(); pending.current=null;},[]);

  async function respond(status:Decision) {
    if (pending.current || message) return;
    const request=new AbortController();
    pending.current=request;
    setLoading(true);
    let submitted=false;
    try {
      const result=await boundedSetup(request,async signal=>{
        const {data}=await supabase.auth.getUser();
        if (signal.aborted) throw new Error();
        if (!data?.user) return null;
        submitted=true;
        const response=await fetch("/api/invitations/accept",{
          method:"POST", signal, cache:"no-store",
          headers:{"Content-Type":"application/json"},body:JSON.stringify({token,status}),
        });
        const reply=await response.json();
        const item=reply?.invitation;
        if (!response.ok || reply?.ok!==true || item?.token!==token ||
            !confirmsDecision(status,item.status,item.relationship,reply.activationState,
              reply.destination,reply.validationRequestId)) throw new Error();
        return reply;
      });
      if (request.signal.aborted) return;
      if (!result) {
        remember(token);
        router.push(buildInviteLoginPath(token));
        return;
      }
      try {
        if(window.localStorage.getItem(INVITE_TOKEN_STORAGE_KEY)===token)
          window.localStorage.removeItem(INVITE_TOKEN_STORAGE_KEY);
      } catch { /* Browser storage cannot undo a confirmed decision. */ }
      if(status==="declined") {
        setMessage("Invitation declined.");
        return;
      }
      setMessage(result.activationState==="pending_validation" ?
        "Invitation accepted. Mentor validation is still required." : "Invitation accepted.");
      router.push(result.destination);
    } catch {
      if(pending.current!==request) return;
      setFailed(true);
      setMessage(submitted ?
        "We couldn’t confirm your decision. Check your invitations before trying again. Use the invited email and matching account type." :
        "We couldn’t check your sign-in. No decision was sent.");
    } finally {
      if(pending.current===request) {
        pending.current=null;
        setLoading(false);
      }
    }
  }

  return <main style={page}>
    <section style={card}>
      <p style={eyebrow}>Playbook Invitation</p>
      <h1 style={title}>Review your invitation</h1>
      {message ? <p role={failed?"alert":"status"}>{message}</p> : <>
        <p style={body}>Use the account that received this invitation. Accepting may still require verification. It does not automatically give access to a scholar’s records.</p>
        <div style={actions}>
          <button type="button" disabled={loading} onClick={()=>void respond("accepted")} style={primary}>
            Accept invitation
          </button>
          <button type="button" disabled={loading} onClick={()=>void respond("declined")} style={secondary}>Decline</button>
          <button type="button" disabled={loading} onClick={()=>{
            remember(token);
            router.push(buildInviteSignupPath(token));
          }} style={secondary}>Create account first</button>
        </div>
        {loading && <p role="status">Checking your decision…</p>}
      </>}
      <Link href="/invitations/received" style={{display:"inline-block",paddingBlock:14}}>Check my invitations</Link>
    </section>
  </main>;
}

const page: React.CSSProperties = {
  minHeight: "100vh",
  background: "#F8F7F4",
  padding: 'clamp(12px,4vw,32px)',
  display: "grid",
  placeItems: "center",
  fontFamily: "system-ui, sans-serif",
};

const card: React.CSSProperties = {
  width: "100%",
  maxWidth: 680,
  boxSizing: "border-box",
  background: "#FFFFFF",
  border: "1px solid #E2E8F0",
  borderRadius: 28,
  minWidth: 0,
  overflowWrap: 'anywhere',
  padding: 'clamp(16px,5vw,34px)',
  boxShadow: "0 24px 70px rgba(15,23,42,.12)",
};

const eyebrow: React.CSSProperties = {
  fontSize: 11,
  letterSpacing: ".14em",
  textTransform: "uppercase",
  fontWeight: 950,
  color: "#B94008",
  margin: 0,
};

const title: React.CSSProperties = {
  fontSize: "clamp(28px,6vw,42px)",
  color: "#0F172A",
  lineHeight: 1,
  margin: "12px 0",
};

const body: React.CSSProperties = {
  color: "#64748B",
  lineHeight: 1.6,
  fontSize: 16,
};

const actions: React.CSSProperties = {
  display: "flex",
  gap: 10,
  flexWrap: "wrap",
  marginTop: 20,
};

const primary: React.CSSProperties = {
  background: "#B94008",
  color: "#FFFFFF",
  border: "none",
  minHeight: 44,
  borderRadius: 999,
  padding: "12px 15px",
  fontWeight: 950,
  cursor: "pointer",
};

const secondary: React.CSSProperties = {
  background: "#FFFFFF",
  color: "#0F172A",
  border: "1px solid #E2E8F0",
  minHeight: 44,
  borderRadius: 999,
  padding: "12px 15px",
  fontWeight: 950,
  cursor: "pointer",
};
