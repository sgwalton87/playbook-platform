import { getEmailVerificationOtpType, type EmailVerificationOtpType } from "./emailVerification";

type CallbackInput =
  | { kind: "code"; code: string }
  | { kind: "email"; hash: string; type: EmailVerificationOtpType }
  | { kind: "fragment"; access: string; refresh: string }
  | { kind: "existing" }
  | { kind: "invalid" };

export function parseCallbackInput(query: URLSearchParams, fragment: URLSearchParams): CallbackInput {
  const invalid = { kind: "invalid" } as const;
  const keys = ["code", "token_hash", "access_token", "refresh_token", "type", "provider", "role"];
  if (keys.some(key => query.getAll(key).length + fragment.getAll(key).length > 1)) return invalid;
  if (["error", "error_code", "error_description"].some(key => query.has(key) || fragment.has(key))) return invalid;
  if (fragment.has("code") || fragment.has("token_hash") || query.has("access_token") || query.has("refresh_token")) return invalid;
  const type = query.get("type") ?? fragment.get("type");
  if (type !== null && !getEmailVerificationOtpType(type)) return invalid;
  const implicit = fragment.has("access_token") || fragment.has("refresh_token");
  if (Number(implicit) + Number(query.has("code")) + Number(query.has("token_hash")) > 1) return invalid;
  if (implicit) {
    const access = fragment.get("access_token");
    const refresh = fragment.get("refresh_token");
    return access && refresh ? { kind: "fragment", access, refresh } : invalid;
  }
  if (query.has("token_hash")) {
    const hash = query.get("token_hash");
    const emailType = getEmailVerificationOtpType(query.get("type"));
    return hash && emailType ? { kind: "email", hash, type: emailType } : invalid;
  }
  if (query.has("code")) {
    const code = query.get("code");
    return code ? { kind: "code", code } : invalid;
  }
  // A clean continuation may use a verified session but must not reset inactivity.
  return type === null ? { kind: "existing" } : invalid;
}
