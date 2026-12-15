import { PbosRuntimeUnavailableError } from "./runtime-unavailable";
import { getVercelOidcTokenSync } from "@vercel/oidc";

// Restrict both the token audience and the destination for signed learner payloads.
const origin = "https://pbos-core-73684447076.us-west1.run.app";
const providerPattern = /^\/\/iam\.googleapis\.com\/projects\/73684447076\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/;
const invoker = "pbos-playbook-invoker@playbook-platform-500403.iam.gserviceaccount.com";

export function privateInvocationConfigured(env: Readonly<Record<string, string | undefined>>): boolean {
  return env.VERCEL_ENV === "production" && env.PBOS_API_URL === origin + "/pbos/v1" &&
    providerPattern.test(env.PBOS_GOOGLE_PROVIDER ?? "");
}

export async function invocationHeaders(endpoint: string, fetcher: typeof fetch): Promise<Record<string, string>> {
  const provider = process.env.PBOS_GOOGLE_PROVIDER;
  if (process.env.VERCEL_ENV !== "production" && !provider && new URL(endpoint).origin !== origin) return {};
  if (!privateInvocationConfigured(process.env) || endpoint !== origin + "/pbos/v1") {
    throw new Error("Private PBOS invocation is not configured.");
  }
  async function exchangeRequest(url: string, init: RequestInit) {
    try {
      const response = await fetcher(url, init);
      if ([502, 503, 504].includes(response.status)) throw new PbosRuntimeUnavailableError();
      return response;
    } catch (error) {
      if (error instanceof TypeError || (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name))) {
        throw new PbosRuntimeUnavailableError();
      }
      throw error;
    }
  }
  const options = { method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000) } as const;
  try {
    const subjectToken = getVercelOidcTokenSync();
    if (!subjectToken) throw new Error();
    const exchange = await exchangeRequest("https://sts.googleapis.com/v1/token", {
      ...options, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        audience: provider, grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
        requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
        scope: "https://www.googleapis.com/auth/cloud-platform",
        subjectTokenType: "urn:ietf:params:oauth:token-type:jwt", subjectToken
      })
    });
    if (!exchange.ok) throw new Error();
    const access: unknown = (await exchange.json()).access_token;
    if (typeof access !== "string" || !access.trim()) throw new Error();
    const response = await exchangeRequest("https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/" + invoker + ":generateIdToken", {
      ...options, headers: { "Content-Type": "application/json", Authorization: "Bearer " + access },
      body: JSON.stringify({ audience: origin, includeEmail: true })
    });
    if (!response.ok) throw new Error();
    const token: unknown = (await response.json()).token;
    if (typeof token !== "string" || !token.trim()) throw new Error();
    return { "X-Serverless-Authorization": "Bearer " + token };
  } catch (error) {
    if (error instanceof PbosRuntimeUnavailableError) throw error;
    throw new Error("Private PBOS authentication failed.");
  }
}
