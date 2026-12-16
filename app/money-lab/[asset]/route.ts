import {terms,tiles,categories} from "@/lib/money-lab/content.mjs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { workshopActor } from "@/lib/money-lab/authority";

export async function GET(_req:Request,context:{params:Promise<{asset:string}>}){
 const {asset}=await context.params;
 const sound=/^(?:[0-9]|1[0-9]|2[0-3])\.mp3$/.test(asset);
 const script=/^(?:enter|client|coach|content|engine|lesson|menu|resources|penny|teaching)\.mjs$/.test(asset);
 const actor=await workshopActor().catch(()=>null);
 if(!(script||sound||asset==="style.css"||asset==="calkids.svg")||!actor)
   return new Response(null,{status:404});
 if(asset==="content.mjs"&&!actor.host){
  const json=JSON.stringify({terms,categories,tiles:tiles.map(([question])=>[question])});
  return new Response('export const {terms,categories,tiles}='+json,{headers:{"Content-Type":"text/javascript","Cache-Control":"private, no-store","Vary":"Cookie"}});
 }
 const file=await readFile(join(process.cwd(),"lib/money-lab",sound?"audio":"",asset));
 const type=script?"text/javascript":sound?"audio/mpeg":asset==="style.css"?"text/css":"image/svg+xml";
 return new Response(new Uint8Array(file),{headers:{"Content-Type":type,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
}
