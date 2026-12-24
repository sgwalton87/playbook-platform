const clean=(x,max=200)=>typeof x==='string'&&x===x.trim()&&x.length>0&&x.length<=max&&!/[\u0000-\u001f\u007f{}]/.test(x);
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(x);
const email=x=>clean(x)&&/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(x);
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const fields=['templateVersion','customer','customerSignerName','customerSignerTitle','customerSignerEmail','customerSignerReviewRef','providerSignerName','providerSignerTitle','providerSignerReviewRef','payerLegalName','payerContact','payerReviewRef','currency','licenseCents','implementationCents','servicesCents','discountCents','taxCents'];
const cents=n=>Number.isSafeInteger(n)&&n>=0&&n<=10_000_000_000;
function check(v){if(!v)throw Error('Quote draft unavailable')}
export function normalizeQuoteDraft(input){
 check(exact(input,['action','quoteId','expectedVersion','draft'])&&input.action==='save'&&id(input.quoteId)&&Number.isSafeInteger(input.expectedVersion)&&input.expectedVersion>=0&&input.expectedVersion<2147483647);
 const d=input.draft;check(exact(d,fields));
 for(const k of fields.filter(k=>!k.endsWith('Cents')))check(clean(d[k]));
 check(d.currency==='USD'&&email(d.customerSignerEmail)&&email(d.payerContact)&&d.customerSignerEmail.toLowerCase()!==d.payerContact.toLowerCase());
 for(const k of fields.filter(k=>k.endsWith('Cents')))check(cents(d[k]));
 const subtotal=d.licenseCents+d.implementationCents+d.servicesCents;
 const total=subtotal-d.discountCents+d.taxCents;
 check(d.discountCents<=subtotal&&cents(total)&&total>0);
 return {quote_id:input.quoteId,expected_version:input.expectedVersion,draft:d};
}
export function makeQuotePost({getClient,privateResponse,env}){
 const denied=()=>privateResponse({error:'Quote draft unavailable.'},{status:403});
 return async req=>{
  const capability=env.INSTITUTIONAL_CONTRACT_DRAFTS_KEY;
  if(!capability||!/^[a-f0-9]{64}$/.test(capability)||env.INSTITUTIONAL_CONTRACT_DRAFTS!=='enabled'||req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('content-type')!=='application/json'||new URL(req.url).search)return denied();
  try{
   const raw=await req.text();if(raw.length>8192)return denied();
   const input=JSON.parse(raw);
   const supabase=await getClient();
   const {data:{user},error}=await supabase.auth.getUser();if(error||!user)return denied();
   let op,p;
   if(input?.action==='load'&&exact(input,['action','quoteId'])&&id(input.quoteId)){op='load';p={quote_id:input.quoteId};}
   else{op='save';p=normalizeQuoteDraft(input);}
   const result=await supabase.rpc('institutional_quote_intake_command',{capability,op,p});
   if(result.error||!result.data)throw Error('Quote draft unavailable');
   return privateResponse(result.data);
  }catch{return denied()}
 }
}
