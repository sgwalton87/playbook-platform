// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import { verifyPortableScope } from "./portable-scope.mjs";

const source = ["a","b"].map(id=>({id,badge_name:"Studio"}));
const badges = source.map(row=>({sourceId:row.id,name:row.badge_name}));
const learning = {version:1,requirements:[],credentials:[],badges};
const record = {...learning,activities:[],achievements:[],summary:null,exportedAt:"2026-12-22T00:00:00Z"};
test("both downloads retain distinct same-title occurrences",()=>{
  verifyPortableScope("record/export",record,source);
  verifyPortableScope("record/learning",learning,source);
});
test.each([
  {badges:badges.slice(1)}, {badges:[badges[0],badges[0]]},
  {badges:[badges[0],{sourceId:"peer",name:"Studio"}]},
  {badges:[badges[0],{...badges[1],notes:"private"}]},
  {activities:null}, {summary:{private:true}}, {extra:"unexpected"},
])("rejects incomplete or unauthorized Record output %#",patch=>{
  assert.throws(()=>verifyPortableScope("record/export",{...record,...patch},source),assert.AssertionError);
});
