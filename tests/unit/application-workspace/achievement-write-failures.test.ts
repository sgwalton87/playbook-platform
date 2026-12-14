import { afterEach, expect, it, vi } from "vitest";
import { createAchievementWithEvidence } from "@/lib/playbook-record/services/achievements";
import { isCommand } from "@/lib/playbook-record/reviewed-achievement";
const {emitEvent} = vi.hoisted(()=>({emitEvent:vi.fn()}));
vi.mock("@/lib/events",()=>({emitEvent,registerPlaybookEventHandlers:vi.fn()}));
afterEach(()=>{vi.resetAllMocks();vi.unstubAllGlobals();});
const command = {requestId:crypto.randomUUID(),consent:true as const,proposed:{title:"Service",category:"service",
  description:"",evidenceUrl:"https://example.org",evidenceTitle:"Proof",reflection:"private"}};
it.each([400,401,403,409,503])("does not publish an event on %s",async status=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(Response.json({},{status})));
  await expect(createAchievementWithEvidence("owner",command)).rejects.toThrow();
  expect(emitEvent).not.toHaveBeenCalled();
});
it("publishes only the first confirmation without private evidence",async()=>{
  const receipt = {recordId:"r",achievementId:"a"};
  vi.stubGlobal("fetch",vi.fn().mockResolvedValueOnce(Response.json({...receipt,created:true}))
    .mockResolvedValueOnce(Response.json({...receipt,created:false})));
  await createAchievementWithEvidence("owner",command);
  await createAchievementWithEvidence("owner",command);
  expect(emitEvent).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(emitEvent.mock.calls)).not.toMatch(/private|example.org/);
});
it("rejects owner, verification, unsafe link and consent overrides",()=>{
  expect(isCommand(command)).toBe(true);
  expect(isCommand({...command,consent:false})).toBe(false);
  expect(isCommand({...command,profileId:"other"})).toBe(false);
  for (const change of [{verified:true},{title:"  "},{category:"invalid"},{evidenceUrl:"javascript:x"},{title:[]}])
    expect(isCommand({...command,proposed:{...command.proposed,...change}})).toBe(false);
});
