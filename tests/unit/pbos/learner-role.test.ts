import { expect, it } from "vitest";
import { pbosRoleForLearner } from "@/lib/pbos/learner-role";
import { OpportunityJourneyService } from "@/lib/pbos/opportunity-journey-service";
import { ApplicationSupportRequestService } from "@/lib/pbos/application-support-request";
import { PlaybookIdentityMapper } from "@/pbos/connector/identity-mapper";

it.each([
  ["scholar", "SCHOLAR"],
  ["scholar-athlete", "SCHOLAR_ATHLETE"],
  ["transition-youth", "TRANSITION_YOUTH"]
] as const)("preserves %s for discovery, decisions and requests", async (profile, expected) => {
  const role = pbosRoleForLearner(profile);
  const seen: string[] = [];
  const registers = {
    async registerIdentity(user: string, mapped: typeof role) {
      seen.push(mapped);
      return new PlaybookIdentityMapper().mapSupabaseIdentity(user, mapped);
    }
  };
  const unused = async () => { throw new Error("unexpected write"); };
  const service = new OpportunityJourneyService({
    persistMatches: async () => [], completeMatchDelivery: async () => undefined,
    stageDecision: async () => { throw new Error("stop at decision"); }, completeDecision: unused
  }, { ...registers, publish: async () => ["test"] });
  const actor = { role, actorId: "fixture", ownerId: "fixture", approvalId: "test" };
  await service.discover({ ...actor, signals: {skills:[],majors:[],careers:[],opportunities:[]} });
  await expect(service.decide({ ...actor, matchId:"match", requestId:"request", decision:"SAVED" })).rejects.toThrow("stop at decision");
  const support = new ApplicationSupportRequestService({
    createRequest: async () => { throw new Error("stop at request"); }, claimDispatch: async () => true, markDelivered: unused
  }, { ...registers, publishRequest: unused });
  await expect(support.request({ ...actor, scholarId:"fixture", workspaceId:"ws", category:"OTHER",
    summary:"Test request", idempotencyKey:"fixture-key", relationship:{ relationshipId:"test", scholarId:"fixture",
    supporterId:"helper", supporterEmail:"", status:"active", permissions:["support_tasks"] } })).rejects.toThrow("stop at request");
  expect(seen).toEqual([expected, expected, expected]);
});
