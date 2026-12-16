import { expect,it } from "vitest";
import { buildScholarRecord } from "@/lib/scholar";
import { buildAcademicIntelligence } from "@/lib/academic-intelligence";
import { academicNumber } from "@/lib/scholar/academic-values";

it.each([null,undefined," ","N/A",-1,Infinity,false,{}])("keeps invalid credits unknown (%s)",value=>{
  expect(academicNumber(value)).toBeNull();
});
it("avoids partial credit totals throughout the record and academic engines",()=>{
  const courses=[{name:"History",credits:5,completed:true},{name:"English",completed:true}];
  const record=buildScholarRecord({courses});
  expect(record.academics.creditsEarned).toBeNull();
  expect(record.ai.canonicalProfile.transcript.credits).toBeNull();
  expect(buildAcademicIntelligence(courses)).toMatchObject({passedCredits:null,graduationProgress:null,totalCredits:null});
  expect(record.academics.agSummary.percent).toBeNull();
  expect(record.academics.agProgress[0].met).toBeNull();
});
it("preserves actual zero and full reports",()=>{
  const courses=[{id:"abc",name:"Music",credits:0,completed:true}];
  const record=buildScholarRecord({courses,agProgress:Array.from("ABCDEFG",subject=>({subject,years_completed:0}))});
  expect(record.academics.agSummary).toMatchObject({subjectsReported:7,percent:0});
  expect(record.sourceCourses[0]).toEqual({sourceId:"abc",name:"Music",credits:0});
  expect(record.ai.canonicalProfile.transcript.credits).toBe(0);
  expect(buildAcademicIntelligence(courses).passedCredits).toBe(0);
});

it.each([
  {completed:false},{passed:false},{status:"in_progress"},{in_progress:true},
  {status:"withdrawn"},{status:"failed",completed:true},{passed:false,completed:true},
  {status:"planned"},{status:"in progress"},{status:"unknown"},
])("excludes unearned credit without dropping course history %o", flags=>{
  const courses=[{id:"earned",name:"Math",credit:3,completed:true},
    {id:"other",name:"Science",credits:5,...flags}];
  const record=buildScholarRecord({courses});
  expect(record.academics.creditsEarned).toBe(3);
  expect(record.ai.canonicalProfile.transcript.credits).toBe(3);
  expect(record.sourceCourses.map(row=>row.sourceId)).toEqual(["earned","other"]);
  expect(buildAcademicIntelligence(courses)).toMatchObject({passedCredits:3,totalCredits:8});
});
it("retains zero, preserves supplied totals and leaves absent earned credits unknown",()=>{
  const course={name:"Math",credits:5,status:"planned"};
  expect(buildScholarRecord({courses:[course]}).academics.creditsEarned).toBeNull();
  expect(buildScholarRecord({courses:[course],academicSummary:{creditsEarned:0}}).academics.creditsEarned).toBe(0);
  expect(buildScholarRecord({courseHistory:[{...course,credits:0,status:"passed"}]}).academics.creditsEarned).toBe(0);
  expect(buildAcademicIntelligence([{...course,status:"completed",credits:null}]).passedCredits).toBeNull();
});
