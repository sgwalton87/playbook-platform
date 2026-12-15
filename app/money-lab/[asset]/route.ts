import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { workshopActor } from "@/lib/money-lab/authority";

export async function GET(_req:Request,context:{params:Promise<{asset:string}>}){
 const {asset}=await context.params;
 const sound=/^(?:[0-9]|1[0-9]|2[0-3])\.mp3$/.test(asset);
 const script=/^(?:enter|client|coach|content|engine|lesson|menu|resources|penny|teaching)\.mjs$/.test(asset);
 if(!(script||sound||asset==="style.css"||asset==="calkids.svg")||!await workshopActor().catch(()=>null))
   return new Response(null,{status:404});
 const file=await readFile(join(process.cwd(),"lib/money-lab",sound?"audio":"",asset));
 const type=script?"text/javascript":sound?"audio/mpeg":asset==="style.css"?"text/css":"image/svg+xml";
 return new Response(new Uint8Array(file),{headers:{"Content-Type":type,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
}
