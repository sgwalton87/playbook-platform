import { unstable_cache } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { requirePlatformOperator } from "@/lib/auth/requirePlatformOperator";
import { readReport } from "@/lib/morning-review/report";
import MorningReview from "./MorningReview";

export const dynamic = "force-dynamic";
export const metadata = {title:"Morning review", robots:{index:false,follow:false}};

// Cache only the public repository summary. No session or private profile enters the cache.
const snapshot = unstable_cache(() => readReport(), ["playbook-morning-v2"], {revalidate:1200});
// Share only public data across retries, never the operator decision.
function retrySnapshot() {
  // A new minute must not serve an expired entry during background revalidation.
  const minute = String(Math.floor(Date.now() / 60000));
  return unstable_cache(() => readReport(), ["playbook-morning-pdf-v1", minute], {revalidate:60})();
}
async function loadAuthorizedReport(preparePdf: boolean) {
  const access = await requirePlatformOperator({requireActive:true});
  if (!access.authenticated) redirect("/login?next=/admin/morning-review");
  if (!access.authorized) notFound();
  const report = await (preparePdf ? retrySnapshot() : snapshot()).catch(()=>null);
  const current = await requirePlatformOperator({requireActive:true});
  if (!current.authorized) notFound();
  return {report,now:Date.now()};
}

export default async function MorningPage({searchParams}: {
  searchParams?: Promise<Record<string,string|string[]|undefined>>;
} = {}) {
  const preparePdf = (await searchParams)?.prepare === "pdf";
  const {report,now} = await loadAuthorizedReport(preparePdf);
  const commit = process.env.VERCEL_GIT_COMMIT_SHA;
  return <MorningReview preparePdf={preparePdf} report={report} now={now} commit={commit && /^[a-f0-9]{40}$/.test(commit) ? commit : null}/>;
}
