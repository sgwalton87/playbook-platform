import {enabled,html} from "@/lib/book-correspondence/server";
import {accountLoginPage,validKind} from "@/lib/book-correspondence/account-views.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
// Public resources and sign-in handoff only. Never load or render private records here.
export async function GET(req:Request){
 const kind=validKind(new URL(req.url).searchParams.get("kind")??"contributor");
 const open=enabled(req);
 return html(accountLoginPage(kind,{closed:!open}),open?200:503);
}
