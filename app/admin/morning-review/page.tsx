import { unstable_cache } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { requirePlatformOperator } from "@/lib/auth/requirePlatformOperator";
import { readReport } from "@/lib/morning-review/report";
import MorningReview from "./MorningReview";

export const dynamic = "force-dynamic";
export const metadata = {title:"Morning review", robots:{index:false,follow:false}};

// Cache only the public repository summary. No session or private profile enters the cache.
const snapshot = unstable_cache(() => readReport(), ["playbook-morning-v2"], {revalidate:1200});
async function loadAuthorizedReport() {
  const access = await requirePlatformOperator({requireActive:true});
  if (!access.authenticated) redirect("/login?next=/admin/morning-review");
  if (!access.authorized) notFound();
  const report = await snapshot().catch(()=>null);
  const current = await requirePlatformOperator({requireActive:true});
  if (!current.authorized) notFound();
  return {report,now:Date.now()};
}

export default async function MorningPage() {
  const {report,now} = await loadAuthorizedReport();
  const commit = process.env.VERCEL_GIT_COMMIT_SHA;
  return <MorningReview report={report} now={now} commit={commit && /^[a-f0-9]{40}$/.test(commit) ? commit : null}/>;
}
