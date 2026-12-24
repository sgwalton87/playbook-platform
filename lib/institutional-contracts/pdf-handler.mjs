import {createHash} from 'node:crypto';
import {renderContractDraftPdf} from './pdf.mjs';
export function makeDraftPdfPost({getClient,privateResponse,env}){
 const denied=()=>privateResponse({error:'Draft PDF unavailable.'},{status:403});
 return async req=>{
  const capability=env.INSTITUTIONAL_CONTRACT_DRAFTS_KEY;
  if(!capability||!/^[a-f0-9]{64}$/.test(capability)||env.INSTITUTIONAL_CONTRACT_DRAFTS!=='enabled'||req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('content-type')!=='application/json'||new URL(req.url).search)return denied();
  try{
   const raw=await req.text();if(raw.length>2048)return denied();
   const p=JSON.parse(raw);
   if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).length!==4||
      typeof p.quoteId!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(p.quoteId)||
      !Number.isSafeInteger(p.quoteVersion)||p.quoteVersion<1||p.quoteVersion>2147483647||
      typeof p.draftId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(p.draftId)||
      typeof p.digest!=='string'||!/^[a-f0-9]{64}$/.test(p.digest))return denied();
   const supabase=await getClient();
   async function read(){
    const {data:{user},error}=await supabase.auth.getUser();if(error||!user||typeof user.id!=='string')throw Error();
    const result=await supabase.rpc('institutional_contract_pdf_command',{capability,p});
    const d=result.data;
    if(result.error||!d||d.id!==p.draftId||d.quoteId!==p.quoteId||d.quoteVersion!==p.quoteVersion||d.digest!==p.digest||d.state!=='draft_only'||
       typeof d.templateDigest!=='string'||!/^[a-f0-9]{64}$/.test(d.templateDigest)||typeof d.document!=='string'||
       createHash('sha256').update(d.document,'utf8').digest('hex')!==d.digest)throw Error();
    return {draft:d,userId:user.id};
   }
   const first=await read();
   const bytes=await renderContractDraftPdf(first.draft);
   const current=await read();
   if(current.userId!==first.userId||current.draft.document!==first.draft.document||current.draft.templateDigest!==first.draft.templateDigest)return denied();
   return new Response(new Uint8Array(bytes),{headers:{'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="institutional-draft.pdf"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  }catch{return denied()}
 }
}
