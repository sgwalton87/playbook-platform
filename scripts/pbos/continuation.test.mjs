// @vitest-environment node
import {test} from "vitest";
import assert from "node:assert/strict";
import {selectWork, backlog} from "./continuation.mjs";

const base = "1".repeat(40);
const prefix = "agent/pbos-queue-";
const pr = {number: 1, headRefName: prefix + "test", isDraft:false,
  headRefOid:"2".repeat(40), reviewDecision:"REVIEW_REQUIRED", changedFiles:1,
  files:[{path:"tests/pending.ts"}]};
const input = {base, enabled:true, running:[], open:[pr], used:[]};
const tasks = [
  {topic:"test", files:["tests/pending.ts"]},
  {topic:"dependent", files:["tests/other.ts"], requires:["test"]},
  {topic:"independent", files:["tests/separate.ts"]},
];

test("a pending review holds its own and dependent work only",()=>{
  const report = selectWork(input,tasks);
  assert.equal(report.next.topic,"independent");
  assert.equal(report.pending[0].sha,pr.headRefOid);
  assert.deepEqual(report.held.map(item=>item.reason),["claimed","prerequisite"]);
});
test("approval alone never unlocks dependent work",()=>{
  const approved = {...input,open:[{...pr,reviewDecision:"APPROVED"}]};
  assert.equal(selectWork(approved,tasks).next.topic,"independent");
  assert.equal(selectWork({...input,open:[],used:[pr.headRefName],verified:["test"]},tasks).next.topic,"dependent");
});
test("foreign branches, drafts and original rename paths reserve files",()=>{
  const draft = {...pr,isDraft:true,headRefName:"other",files:[{path:"other.ts",previous_filename:"TESTS/Pending.ts"}]};
  const result = selectWork({...input,open:[draft]},tasks);
  assert.equal(result.held[0].reason,"open files");
  assert.equal(result.next.topic,"independent");
});
test("a past branch or an earlier claim prevents repeat work",()=>{
  const used = backlog.map(t=>prefix+t.topic);
  assert.equal(selectWork({...input,used}).stop,"no independent work");
  assert.equal(selectWork({...input,used:used.slice(0,1)}).next.topic,backlog[1].topic);
});
test("pause and active worker stop preparation",()=>{
  assert.equal(selectWork({...input,enabled:false}).next,null);
  assert.equal(selectWork({...input,running:["existing worker"]}).next,null);
});
test("incomplete scope, malformed heads and duplicate topics fail closed",()=>{
  assert.throws(()=>selectWork({...input,open:[{...pr,changedFiles:2}]}));
  assert.throws(()=>selectWork({...input,open:[{...pr,headRefOid:"stale"}]}));
  assert.throws(()=>selectWork(input,[tasks[0],tasks[0]]));
});
