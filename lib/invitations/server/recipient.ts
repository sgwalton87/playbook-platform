import { NextResponse } from "next/server";
import { requirePlaybookRole, PLAYBOOK_ROLES, type PlaybookRole } from "@/lib/roles/registry";
import { isPlatformOperatorRole } from "@/lib/auth/platformOperator";
import type { requireUser } from "@/lib/supabase/server";

export function privateReply(body: object, {status=200}={}) {
  return NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
}

// Resolve the account independently of the invitation's proposed relationship.
export async function recipientRole(
  client: Awaited<ReturnType<typeof requireUser>>["supabase"], owner: string,
): Promise<PlaybookRole | null> {
  const {data,error}=await client.from("profiles").select("role,profile_mode,is_active").eq("id",owner).maybeSingle();
  if (error) throw new Error("Unable to check account");
  if (data?.is_active !== true || isPlatformOperatorRole(data.role)) return null;
  const raw=data.profile_mode ?? data.role;
  if (typeof raw !== "string") return null;
  try {
    const role=requirePlaybookRole(raw);
    return typeof role==="string" && Object.hasOwn(PLAYBOOK_ROLES,role) ? role : null;
  } catch { return null; }
}
