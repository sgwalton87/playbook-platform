// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SignedPlaybookPbosTransport, PbosRuntimeUnavailableError } from "./signed-server-transport";
import { hasJourneyConfiguration } from "../../lib/pbos/activation-config";

vi.mock("@vercel/oidc", () => ({ getVercelOidcTokenSync: () => "fixture-subject" }));
const origin = "https://pbos-core-73684447076.us-west1.run.app";
const endpoint = origin + "/pbos/v1";
const provider = "//iam.googleapis.com/projects/73684447076/locations/global/workloadIdentityPools/fixture/providers/fixture";
const credentials = { organizationId:"org", connectorId:"connector", keyId:"test", secretBase64:Buffer.alloc(32,3).toString("base64") };
const request = { operation:"HEALTH_CHECK" as const, correlationId:"test", apiVersion:"v1" as const, payload:{marker:"private-fixture"} };
beforeEach(() => {
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("PBOS_GOOGLE_PROVIDER",provider);
  vi.stubEnv("PBOS_API_URL",endpoint);
});
afterEach(() => { vi.unstubAllEnvs(); });

it("exchanges the workload token, then sends only the service ID token and PBOS signature to Cloud Run", async () => {
  const send = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({access_token:"fixture-access"}))
    .mockResolvedValueOnce(Response.json({token:"fixture-invocation"}))
    .mockResolvedValueOnce(Response.json({success:true,apiVersion:"v1",correlationId:"test",output:{},provenance:[]}));
  await new SignedPlaybookPbosTransport(endpoint, credentials, send).send(request);
  const [sts, iam, invocation] = send.mock.calls;
  expect(sts[0]).toBe("https://sts.googleapis.com/v1/token");
  expect(JSON.parse(String(sts[1]?.body))).toMatchObject({audience:provider,subjectToken:"fixture-subject"});
  expect(iam[0]).toBe("https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/pbos-playbook-invoker@playbook-platform-500403.iam.gserviceaccount.com:generateIdToken");
  expect(JSON.parse(String(iam[1]?.body))).toEqual({audience:origin,includeEmail:true});
  expect(iam[1]?.headers).toMatchObject({Authorization:"Bearer fixture-access"});
  expect(JSON.stringify([sts,iam])).not.toContain("private-fixture");
  expect(invocation[0]).toBe(endpoint);
  expect(invocation[1]?.headers).toMatchObject({"X-Serverless-Authorization":"Bearer fixture-invocation","x-pbos-signature":expect.stringMatching(/^[0-9a-f]{64}$/)});
  expect(JSON.stringify(invocation)).not.toMatch(/fixture-access|fixture-subject/);
  for (const [,init] of send.mock.calls) expect(init).toMatchObject({cache:"no-store",redirect:"error"});
});

it.each(["preview","wrong project","missing provider","wrong destination"])("refuses %s before sending", async problem => {
  if (problem==="preview") vi.stubEnv("VERCEL_ENV","preview");
  if (problem==="wrong project") vi.stubEnv("PBOS_GOOGLE_PROVIDER",provider.replace("73684447076","1"));
  if (problem==="missing provider") vi.stubEnv("PBOS_GOOGLE_PROVIDER","");
  if (problem==="wrong destination") vi.stubEnv("PBOS_API_URL","https://staging.invalid/pbos/v1");
  const send = vi.fn<typeof fetch>();
  await expect(new SignedPlaybookPbosTransport(process.env.PBOS_API_URL!,credentials,send).send(request)).rejects.toThrow("not configured");
  expect(send).not.toHaveBeenCalled();
  expect(hasJourneyConfiguration("PBOS_APPLICATION_JOURNEY_APPROVAL_ID",{
    ...process.env,PBOS_APPLICATION_JOURNEY_APPROVAL_ID:"app",PBOS_ORGANIZATION_ID:"org",PBOS_CONNECTOR_ID:"id",
    PBOS_CONNECTOR_KEY_ID:"key",PBOS_CONNECTOR_SECRET_BASE64:"fixture"
  })).toBe(false);
});

it.each([1,2])("stops at failed exchange step %i without leaking the provider response", async step => {
  const send = vi.fn<typeof fetch>();
  if(step===2) send.mockResolvedValueOnce(Response.json({access_token:"fixture-access"}));
  send.mockResolvedValueOnce(new Response("private failure detail",{status:403}));
  await expect(new SignedPlaybookPbosTransport(endpoint,credentials,send).send(request)).rejects.toThrow(/^Private PBOS authentication failed\.$/);
  expect(send).toHaveBeenCalledTimes(step);
});

it.each([1,2])("keeps exchange outages recoverable at step %i", async step => {
  for (const failure of [502,503,504,new TypeError("network"),new DOMException("timeout","TimeoutError")]) {
    const send = vi.fn<typeof fetch>();
    if (step === 2) send.mockResolvedValueOnce(Response.json({access_token:"fixture-access"}));
    if (typeof failure === "number") send.mockResolvedValueOnce(new Response(null,{status:failure}));
    else send.mockRejectedValueOnce(failure);
    await expect(new SignedPlaybookPbosTransport(endpoint,credentials,send).send(request)).rejects.toBeInstanceOf(PbosRuntimeUnavailableError);
    expect(send).toHaveBeenCalledTimes(step);
  }
});
