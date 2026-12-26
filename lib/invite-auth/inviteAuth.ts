export const INVITE_TOKEN_STORAGE_KEY = "playbook_pending_invite_token";

export const INVITATION_INBOX = "/invitations/received";

// A return hint is only navigation. The inbox resolves invitations for the signed-in user.
// Accept old generated login links but never propagate their locator.
export function wantsInvitationInbox(params: Pick<URLSearchParams,"get" | "getAll">) {
  const value=params.get("invite");
  return !!value && params.getAll("invite").length===1 && (value==="inbox" || /^[a-f0-9]{64}$/i.test(value));
}

export function withInviteReturn(path:string, requested:boolean):string {
  return requested ? path + (path.includes("?") ? "&" : "?") + "invite=inbox" : path;
}

export function afterInviteAuth(destination:string, requested:boolean, profile:{
  onboarding_completed?:boolean | null; is_active?:boolean | null; is_admin?:boolean | null; role?:string | null;
} | null):string {
  if (!requested || destination==="/admin" || profile?.is_admin || profile?.role==="founder" ||
      profile?.role==="admin" || profile?.is_active===false) return destination;
  if (destination.startsWith("/start?")) return withInviteReturn(destination,true);
  return profile?.is_active===true && profile.onboarding_completed===true ? INVITATION_INBOX : destination;
}

export function buildInviteLoginPath(token: string) {
  return withInviteReturn("/login", shouldResumeInvite(token));
}

export function buildInviteSignupPath(token: string) {
  return withInviteReturn("/login?mode=signup", shouldResumeInvite(token));
}

export function getInviteRedirectPath(token?: string | null) {
  if (!token) return "/role-select";
  return `/invite/${encodeURIComponent(token)}`;
}

export function shouldResumeInvite(token?: string | null) {
  return Boolean(token && token.trim().length > 10);
}
