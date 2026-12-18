// Server-side contract test only. No default transport, browser entry point or credential store.
import {URLSearchParams} from 'node:url';
const endpoint='https://auth.stage.bill.com/authx/token';

export async function checkSandbox(config,readPair,transport){
 if(config?.environment!=='sandbox'||config.signInHost!=='login.stage.us.bill.com'||
    config.scope!=='Accounting data access'||!config.approvedOrganization||
    config.organization!==config.approvedOrganization||config.seller!=='Playbook Series Inc.'||
    config.noAddedCost!==true||config.approvedForTest!==true){
  return {status:'held'};
 }
 try{
  const pair=await readPair();
  if(pair?.environment!=='sandbox'||pair.organization!==config.organization||
     ![pair.clientId,pair.clientSecret].every(value=>typeof value==='string'&&value.trim().length)){
   return {status:'held'};
  }
  const response=await transport(endpoint,{
   method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),
   headers:{'Content-Type':'application/x-www-form-urlencoded'},
   body:new URLSearchParams({grant_type:'client_credentials',client_id:pair.clientId,client_secret:pair.clientSecret}).toString()
  });
  if(response.status!==200||response.redirected)return {status:'unverified'};
  const data=await response.json();
  if(data.token_type!=='Bearer'||typeof data.access_token!=='string'||!data.access_token.trim()||
     !Number.isInteger(data.expires_in)||data.expires_in<=0)return {status:'unverified'};
  // Authentication alone cannot establish organization ownership or invoicing permissions.
  return {status:'authenticated',expiresIn:data.expires_in};
 }catch{
  return {status:'unverified'};
 }
}
