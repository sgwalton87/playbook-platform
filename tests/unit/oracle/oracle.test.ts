import { describe, expect, it } from "vitest";
import { askOracle } from "@/lib/oracle";

describe("Oracle", () => {
  it("answers opportunity questions", () => {
    const answer = askOracle({
      question: "What scholarships match this student?",
      courses: [{ name: "Biology", subject: "science", credits: 10, completed: true }],
    });

    expect(answer.type).toBe("opportunities");
    expect(answer.answer).toContain("matched opportunities");
  });
});

it.each([0, 12.5, 100])("preserves a supplied trust score of %s", trustScore => {
  expect(askOracle({question:"Trust?",trustScore}).answer).toContain(trustScore+"%");
});
it.each([undefined,NaN,Infinity,-1,101])("does not invent missing or invalid trust %s", trustScore=>{
  const result=askOracle({question:"Trust?",trustScore});
  expect(result.answer).not.toContain("%");
  expect(result.evidence).toEqual([]);
});
it("hands record questions to the owner without claiming evidence",()=>{
  const result=askOracle({question:"Where are my achievements?"});
  expect(result.type).toBe("records");
  expect(result.answer).toContain("Digital Scholar Record");
  expect(result.evidence).toEqual([]);
});
