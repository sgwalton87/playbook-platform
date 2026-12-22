// @vitest-environment node
import {generateKeyPairSync} from "node:crypto";
import {it,expect} from "vitest";
import {authenticRecord,decideSupervisorRequest,issueRecord,prepareSupervisorEmail,verifiedEntry} from "@/lib/playbook-record/supervisor-proof";
import {renderToBuffer,Document,Page,Text} from "@react-pdf/renderer";
import {createElement as el} from "react";

const owner="scholar";
const entry={owner,kind:"activity" as const,id:"activity",revision:"1",title:"Reading",
  hours:10,dates:"May",organization:"School",details:"Tutoring"};
const assignment={entry,supervisor:"teacher",email:"teacher@example.invalid",id:"scope",
  expiresAt:999,authorized:true,revoked:false};
const actor={id:"teacher",verifiedEmail:assignment.email};
const origin="https://example.invalid";
const {privateKey,publicKey}=generateKeyPairSync("ed25519");
function start(){
  const {invitation,email}=prepareSupervisorEmail(assignment,owner,true,origin,100);
  const token=email.text.split("#invite=")[1];
  let used=false;
  const consume=async()=>{if(used)return false;used=true;return true;};
  const decide=(by=actor,at=110,a=assignment,secret=token)=>decideSupervisorRequest(a,invitation,by,secret,"confirmed",at,consume);
  return {decide,email,invitation,token,consume};
}
it("keeps the entry private and requires consent and an independent supervisor",()=>{
  expect(start().email.text).not.toContain(entry.title);
  expect(()=>prepareSupervisorEmail(assignment,owner,false,origin,100)).toThrow();
  expect(()=>prepareSupervisorEmail({...assignment,supervisor:owner},owner,true,origin,100)).toThrow();
  expect(()=>prepareSupervisorEmail({...assignment,authorized:false},owner,true,origin,100)).toThrow();
});
it("rejects wrong accounts, expired links, reassignment and replay",async()=>{
  const {decide}=start();
  await expect(decide({...actor,id:owner})).rejects.toThrow();
  await expect(decide({...actor,verifiedEmail:"other@example.invalid"})).rejects.toThrow();
  await expect(decide(actor,999)).rejects.toThrow();
  await expect(decide(actor,105,assignment,"invalid")).rejects.toThrow();
  await expect(decide({...actor,id:"new"},105,{...assignment,supervisor:"new"})).rejects.toThrow();
  await decide();
  await expect(decide()).rejects.toThrow();
});
it("excludes declined entries and stops issuance if a supervisor withdraws mid-render",async()=>{
  const {token,invitation,consume}=start();
  const receipt=await decideSupervisorRequest(assignment,invitation,actor,token,"declined",110,consume);
  expect(verifiedEntry({entry,assignment,receipt},owner,120)).toBe(false);
  const state={entry,assignment,receipt:await start().decide()};
  let withdrawn=false;
  await expect(issueRecord(owner,async()=>[{...state,assignment:{...assignment,revoked:withdrawn}}],privateKey,
    async()=>{withdrawn=true;return Buffer.from("fixture");},()=>120)).rejects.toThrow();
});
it("binds the receipt to the complete file, current hours and live supervisor decision",async()=>{
  const state={entry,assignment,receipt:await start().decide()};
  const {receipt,bytes}=await issueRecord(owner,async()=>[state],privateKey,
    async()=>renderToBuffer(el(Document,{},el(Page,{},el(Text,{},"TEST ONLY")))),()=>120);
  const current={...receipt,revoked:false};
  expect(authenticRecord(owner,[state],bytes,current,publicKey,130)).toBe(true);
  expect(authenticRecord(owner,[state],Buffer.concat([bytes,Buffer.from("extra page")]),current,publicKey,130)).toBe(false);
  expect(authenticRecord(owner,[state],bytes,{...current,revoked:true},publicKey,130)).toBe(false);
  expect(authenticRecord(owner,[state],bytes,current,publicKey,999)).toBe(false);
  expect(authenticRecord(owner,[{...state,entry:{...entry,hours:12}}],bytes,current,publicKey,130)).toBe(false);
  expect(authenticRecord(owner,[{...state,assignment:{...assignment,revoked:true}}],bytes,current,publicKey,130)).toBe(false);
});
