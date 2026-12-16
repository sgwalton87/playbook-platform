import {it,expect,vi} from 'vitest';
import {verifyConnection} from '../../../scripts/bill/verify-connection.mjs';
const id = '008fiction';
const org = {id,name:'Playbook Series Inc',archived:false};
const token = {token_type:'Bearer',access_token:'fixture'};
function settings(stage) {
  const prefix = 'BILL_'+stage.toUpperCase()+'_';
  return {BILL_ENVIRONMENT:stage,...Object.fromEntries(Object.entries({
    ORGANIZATION_ID:id, ACCESS:'Accounting data access', VERIFIED_ORG_AND_SCOPE:id,
    NO_ADDED_COST_CONFIRMED:'yes', CLIENT_ID:'fixture', CLIENT_SECRET:'example'
  }).map(([k,v])=>[prefix+k,v]))};
}
function mock(...data) {
  return vi.fn(async()=>Response.json(data.shift()));
}
it.each(['production','sandbox'])('checks %s without exposing invoices',async stage=>{
  const send=mock(token,org,{results:[{name:'private'}]});
  const prod=stage==='production';
  const api='https://gateway.'+(prod?'prod':'stage')+'.bill.com/connect/v3/';
  expect(await verifyConnection(settings(stage),send)).toEqual({
    environment:stage,organizationMatched:true,invoiceRead:true
  });
  expect(send.mock.calls.map(([url,opts])=>[url,opts.method,opts.redirect])).toEqual([
    [prod?'https://auth.bill.com/authx/token':'https://auth.stage.bill.com/authx/token','POST','error'],
    [api+'organizations/'+id,'GET','error'],[api+'invoices?max=1','GET','error']
  ]);
  expect(send.mock.calls[1][1].headers.Authorization).toBe('Bearer fixture');
});
it.each([{ACCESS:'Full access'},{VERIFIED_ORG_AND_SCOPE:''},{NO_ADDED_COST_CONFIRMED:'no'}])('blocks before secrets',async override=>{
  const env=settings('production');
  for(const [key,value] of Object.entries(override)) env['BILL_PRODUCTION_'+key]=value;
  const send=vi.fn();
  await expect(verifyConnection(new Proxy(env,{get(o,k){
    if(k.includes('CLIENT')) throw Error('Credential read');
    return o[k];
  }}),send)).rejects.toThrow('Review required');
  expect(send).not.toHaveBeenCalled();
});
it('never substitutes sandbox credentials',async()=>{
  const env={...settings('sandbox'),...settings('production')};
  delete env.BILL_PRODUCTION_CLIENT_SECRET;
  await expect(verifyConnection(env,vi.fn())).rejects.toThrow('Missing credentials');
});
it.each([{...org,id:'008other'},{...org,name:'Other'},{...org,archived:true}])('rejects the wrong account',async row=>{
  const send=mock(token,row);
  await expect(verifyConnection(settings('production'),send)).rejects.toThrow('Organization mismatch');
  expect(send).toHaveBeenCalledTimes(2);
});
it('suppresses provider error details',async()=>{
  await expect(verifyConnection(settings('sandbox'),async()=>{throw Error('private')})).rejects.toThrow(/^BILL request failed$/);
});
