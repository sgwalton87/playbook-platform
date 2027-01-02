import {enabled,html,db,releasePackets} from "@/lib/book-correspondence/server";
import {PACKET_BUCKET} from "@/lib/book-correspondence/release-packets.mjs";
import {unavailablePage} from "@/lib/book-correspondence/views.mjs";
import {createHash} from "node:crypto";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(_req:Request,context:{params:Promise<{packet:string}>}){if(!enabled())return html(unavailablePage(),503);const {packet}=await context.params;const approved=releasePackets();if(!approved||!Object.hasOwn(approved.documents,packet))return new Response("Not found",{status:404});const doc=approved.documents[packet as keyof typeof approved.documents];const {data,error}=await db().storage.from(PACKET_BUCKET).download(doc.path);if(error||!data||data.size>2_000_000)return new Response("Document unavailable",{status:503});const bytes=Buffer.from(await data.arrayBuffer());if(!bytes.subarray(0,5).equals(Buffer.from("%PDF-"))||createHash("sha256").update(bytes).digest("hex")!==doc.sha256)return new Response("Document unavailable",{status:503});return new Response(new Uint8Array(bytes),{headers:{"Content-Type":"application/pdf","Content-Disposition":`attachment; filename="${doc.filename}"`,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});}
