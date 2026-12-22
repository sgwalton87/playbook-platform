"use client";

import { useEffect, useState } from "react";
import SummaryPdf from "./SummaryPdf";
import Image from "next/image";
import PlaybookLogo from "@/components/brand/PlaybookLogo";
import { approvalText, github, reviewer, type Report, type Review } from "@/lib/morning-review/report";
import styles from "./morning.module.css";

const pacific = {timeZone:"America/Los_Angeles"} as const;
const date = (n:number) => new Intl.DateTimeFormat("en-US",{...pacific,day:"numeric",month:"short",year:"numeric"}).format(n);
const time = (n:number) => new Intl.DateTimeFormat("en-US",{...pacific,hour:"numeric",minute:"2-digit",timeZoneName:"short"}).format(n);

function Approval({text}:{text:string}) {
  const [feedback,setFeedback]=useState("");
  return <>
    <h3>Approval for {reviewer}</h3>
    <p>Use only after independent review. Confirm the commit on GitHub before submitting.</p>
    <blockquote>{text}</blockquote>
    <button type="button" onClick={async()=>{
      try {await navigator.clipboard.writeText(text);setFeedback("Copied. Submit your review on GitHub.");}
      catch {setFeedback("Select the text above to copy it manually.");}
    }}>Copy approval</button>
    <p role="status">{feedback}</p>
  </>;
}

function ReviewCard({item,stale}:{item:Review;stale:boolean}) {
  const url=github+"/pull/"+item.number;
  const passed=item.checks.filter(c=>c.state==="passed").length;
  const skipped=item.checks.filter(c=>c.state==="skipped").length;
  const approval=stale ? null : approvalText(item);
  return <article>
    <small>#{item.number} &nbsp; / &nbsp; {stale ? "Refresh required" : item.status}</small>
    <h2>{item.title}</h2>
    <p>Commit <a href={github+"/commit/"+item.sha}>{item.sha.slice(0,7)}</a> · {item.request ?
      <a href={url+"#issuecomment-"+item.request}>Review requested</a> : "Request unconfirmed"}</p>
    <a className={styles.action} href={url+"/files"}>Review #{item.number} on GitHub</a>{" "}
    <a aria-label={"Checks for #"+item.number} href={url+"/checks"}>Checks</a>
    {item.checks.length ? <details>
      <summary>{passed} passed · {skipped} skipped · {item.checks.length-passed-skipped} unresolved</summary>
      <ul>{item.checks.map((c,i)=><li key={i}>{c.name} · <strong>{c.state}</strong></li>)}</ul>
    </details> : <p>Check results unavailable. Open GitHub to verify this commit.</p>}
    {approval ? <Approval text={approval}/> : <p>{stale ? "Refresh the report and verify the latest commit." :
      item.status==="Approved" ? "PlaybookNoReply approved this commit. Confirm remaining release requirements on GitHub." :
      "Approval text is on hold. Check the latest results and review decisions on GitHub."}</p>}
  </article>;
}

export default function MorningReview({report,now,commit,preparePdf=false}:{preparePdf?:boolean;report:Report|null;now:number;commit:string|null}) {
  const [expiredAt,setExpiredAt]=useState<number|null>(null);
  const checkedAt=report?.checkedAt ?? null;
  const remaining=report ? report.checkedAt + 25*60*1000 - now : 0;
  const stale=expiredAt===checkedAt || remaining<=0;
  useEffect(()=>{
    if (!checkedAt || remaining<=0) return;
    const timer=setTimeout(()=>setExpiredAt(checkedAt),remaining);
    return ()=>clearTimeout(timer);
  },[remaining,checkedAt]);
  const activity = report?.activity;
  const ready = report?.items.filter(item=>item.status==="Ready for review").length;
  return <div className={styles.report}>
    <header>
      <PlaybookLogo size={68} priority/>
      <small>Playbook Series Inc. &nbsp; / &nbsp; {date(now)}</small>
      <h1>Morning review</h1>
      <a href="/founder" style={{color:"#ffc380"}}>Open Founder Command Center</a>
      {" · "}
      <a href="/admin/mission-atlas" style={{color:"#ffc380"}}>Open mission atlas</a>
      <p>{report ? (stale ? "This report is over 25 minutes old. Refresh it before reviewing changes or opening a PDF." :
        report.items.length ? "Review the latest Playbook changes, check the evidence and record your decision on GitHub." :
        "No non-draft changes in the Playbook review queue.") :
        "GitHub couldn’t return a complete report. Open the review queue to check outstanding work."}</p>
      {report && <p>Checked {date(report.checkedAt)} at {time(report.checkedAt)} · Updates about every 20 minutes</p>}
    </header>
    <section>
      <small>{stale ? "Snapshot unavailable or expired" : "GitHub queue · Last 24 hours"}</small>
      <h2>What ran overnight?</h2>
      {activity && !stale ? <>
        <dl className={styles.metrics}>
          <div><dt>Scheduled</dt><dd>{activity.scheduled}</dd></div>
          <div><dt>Manual</dt><dd>{activity.manual}</dd></div>
          <div><dt>In progress</dt><dd>{activity.running}</dd></div>
          <div><dt>Unsuccessful</dt><dd>{activity.failed}</dd></div>
        </dl>
        <p>{activity.other>0 && <>{activity.other} other triggers. </>}Starts include runs still in progress. A run can finish without building anything. Check the hourly Codex task separately.</p>
        {activity.latest && <a href={github+"/actions/runs/"+activity.latest}>Inspect latest run</a>}
      </> : <p>Run counts unavailable. <a href={github+"/actions/workflows/pbos-queue.yml"}>Check queue history</a></p>}
      <h2>Review queue</h2>
      {report && !stale && <p>{ready} ready for inspection{report.limited && " in this view"} · {report.drafts} open drafts · <a href={github+"/pulls"}>All pull requests</a></p>}
      <details><summary>How to review a change</summary>
      <ol>
        <li>Open the <a href={github+"/pulls"}>review queue</a> and compare the current commit with the one shown here.</li>
        <li>Check the changes and test results. Only the independent reviewer using {reviewer} should submit an approval. Requests from sgwalton87 are automatic.</li>
        <li>In <strong>Review changes</strong>, choose <strong>Approve</strong> only after verification. Choose <strong>Request changes</strong> if a correction is needed.</li>
      </ol></details>
      <button onClick={()=>window.location.reload()}>Refresh report</button>{" "}
      <button onClick={()=>window.print()}>Print full page</button>{" "}
      <div id="summary" className={styles.exportControls}>
        {report && !stale ? <SummaryPdf autoPrepare={preparePdf} key={report.checkedAt} report={report}/> :
          <>
            <p role="status">{preparePdf ? "PDF unavailable. We couldn’t get a current report. Please try again." : "PDF unavailable until the report is up to date."}</p>
            <form action="/admin/morning-review#summary" method="get">
              <button type="submit" name="prepare" value="pdf">Refresh and prepare PDF</button>
            </form>
          </>}
      </div>
    </section>
    {report?.limited && <p>Showing five recent changes. <a href={github+"/pulls"}>See all pull requests</a></p>}
    <div className={styles.grid}>{report?.items.map(item=><ReviewCard key={item.sha+item.number} item={item} stale={stale}/>)}</div>
    <section>
      <small>Workshop rehearsal · Dec 15, 2026 · Fictional partner</small>
      <h2>What the dashboard counted</h2>
      <p>In this example, two workshops came to $300.50. A $100 payment left $200.50 outstanding. Another $50 was pending, so $150.50 was due immediately. Refreshing twice counted the payment once.</p>
      <p>These archived examples show simulated responses. No live bank or payment data is displayed.</p>
      <details><summary>What still needs finance sign-off?</summary>
        <p>No BILL sign-in is needed to review this code. The finance owner must separately confirm the nonprofit account, bank ownership, receivables access, accounting permissions and cost in <a href="https://app.bill.com/">BILL</a>. A cloud administrator can confirm the approved version numbers in <a href="https://console.cloud.google.com/security/secret-manager">Secret Manager</a> without sharing values.</p>
      </details>
      <details><summary>Simulated connection check</summary>
        <Image alt="Fictional organization check with invoice creation disabled" src="/rehearsal/simulated-connection.png" unoptimized width={1200} height={850}/>
        <a href={github+"/pull/410/files"}>Review the restricted BILL connection and operator checks</a></details>
      <details><summary>Payment history and pending balance</summary>
        <Image alt="Sample invoice with paid, pending and outstanding amounts" src="/rehearsal/mock-payment.png" unoptimized width={1200} height={2338}/>
        <a href={github+"/blob/c7f6694d7f3925b4a4e8271e27714dea42e4d381/tests/unit/bill/receivables.test.mjs"}>Inspect payment and pending balance tests</a></details>
      <details><summary>Mobile partner notes and workshop details</summary>
        <Image alt="Fictional partner notes and session details on a phone" src="/rehearsal/register-mobile.png" unoptimized width={360} height={2783}/>
        <a href={github+"/blob/c7f6694d7f3925b4a4e8271e27714dea42e4d381/tests/fixtures/rollout/finance-browser.mjs"}>Inspect the staff and guest rehearsal</a></details>
    </section>
    <footer>{commit ? "This build · "+commit.slice(0,7) : "Build reference unavailable"} · Approval, merge and deployment are separate steps.</footer>
  </div>;
}
