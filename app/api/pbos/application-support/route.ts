import { requireLearnerAuthority } from "@/lib/auth/learner-authority";
import { pbosRoleForLearner } from "@/lib/pbos/learner-role";
import { hasJourneyConfiguration } from "@/lib/pbos/activation-config";
import { NextRequest } from "next/server";
import { privateResponse } from "@/lib/pbos/private-response";
import { requireUser } from "@/lib/supabase/server";
import { ApplicationSupportRequestService, SUPPORT_CATEGORIES, type SupportCategory } from "@/lib/pbos/application-support-request";
import { PlaybookConnector } from "@/pbos/connector/playbook-connector";
import { PlaybookPbosRuntimeClient } from "@/pbos/connector/pbos-runtime-client";
import { SignedPlaybookPbosTransport } from "@/pbos/connector/signed-server-transport";

class SupportRequestConflict extends Error {}

function required(name: string): string { const value = process.env[name]; if (!value) throw new Error("Missing protected server configuration: " + name); return value; }

export async function GET() {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });
    const [workspaces, relationships] = await Promise.all([
      supabase.from("application_workspaces").select("id,opportunity_name,status,deadline").eq("scholar_id", user.id).order("created_at", { ascending: false }),
      supabase.from("support_relationships").select("id,supporter_id,supporter_email,supporter_name,relationship,status,permissions")
        .eq("scholar_id", user.id).eq("status", "active").is("ended_at", null).contains("permissions", JSON.stringify(["support_tasks"]))
    ]);
    if (workspaces.error) throw new Error(workspaces.error.message);
    if (relationships.error) throw new Error(relationships.error.message);
    return privateResponse({ workspaces: workspaces.data ?? [], relationships: relationships.data ?? [],
      writesAvailable: hasJourneyConfiguration("PBOS_SUPPORT_REQUEST_APPROVAL_ID"), categories: SUPPORT_CATEGORIES });
  } catch {
    return privateResponse({ error: "Support request context failed." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });
    const body = await request.json() as { workspaceId?: unknown; relationshipId?: unknown; category?: unknown;
      summary?: unknown; requestId?: unknown };
    const workspaceId = String(body.workspaceId ?? ""); const relationshipId = String(body.relationshipId ?? "");
    const category = String(body.category ?? "") as SupportCategory; const summary = String(body.summary ?? "");
    const requestId = String(body.requestId ?? "");
    if (!requestId.trim()) return privateResponse({ error: "A support request id is required." }, { status: 400 });
    const workspace = await supabase.from("application_workspaces").select("id,scholar_id").eq("id", workspaceId)
      .eq("scholar_id", user.id).maybeSingle();
    if (workspace.error) throw new Error(workspace.error.message);
    if (!workspace.data) return privateResponse({ error: "Application workspace not found for this Scholar." }, { status: 404 });
    const relationship = await supabase.from("support_relationships")
      .select("id,scholar_id,supporter_id,supporter_email,status,permissions").eq("id", relationshipId)
      .eq("scholar_id", user.id).eq("status", "active").is("ended_at", null).contains("permissions", JSON.stringify(["support_tasks"])).maybeSingle();
    if (relationship.error) throw new Error(relationship.error.message);
    if (!relationship.data) return privateResponse({ error: "Authorized support relationship not found." }, { status: 403 });
    const learner = await requireLearnerAuthority(supabase, user.id, { requireOnboarding: true }).catch(() => null);
    if (!learner) return privateResponse({ error: "A completed learner profile is required." }, { status: 403 });
    const role = pbosRoleForLearner(learner);
    if (!hasJourneyConfiguration("PBOS_SUPPORT_REQUEST_APPROVAL_ID")) return privateResponse({ error: "Sending support requests is temporarily unavailable. Please try again later." }, { status: 503 });
    const client = new PlaybookPbosRuntimeClient(new SignedPlaybookPbosTransport(required("PBOS_API_URL"), {
      organizationId: required("PBOS_ORGANIZATION_ID"), connectorId: required("PBOS_CONNECTOR_ID"),
      keyId: required("PBOS_CONNECTOR_KEY_ID"), secretBase64: required("PBOS_CONNECTOR_SECRET_BASE64")
    }));
    const connector = new PlaybookConnector(client);
    const service = new ApplicationSupportRequestService({
      async createRequest(input) {
        const inserted = await supabase.from("application_support_requests").upsert({ scholar_id: input.scholarId,
          application_workspace_id: input.workspaceId, support_relationship_id: input.relationshipId,
          category: input.category, summary: input.summary, idempotency_key: input.idempotencyKey,
          provenance: input.provenance, pbos_delivery_state: "PENDING" },
        { onConflict: "idempotency_key", ignoreDuplicates: true });
        if (inserted.error) throw new Error(inserted.error.message);
        const saved = await supabase.from("application_support_requests")
          .select("id,application_workspace_id,support_relationship_id,category,summary,pbos_delivery_state,provenance")
          .eq("scholar_id", input.scholarId).eq("idempotency_key", input.idempotencyKey).single();
        if (saved.error || !saved.data) throw new Error("Support request persistence failed.");
        const row = saved.data;
        if (row.application_workspace_id !== input.workspaceId || row.support_relationship_id !== input.relationshipId ||
            row.category !== input.category || row.summary !== input.summary) {
          throw new SupportRequestConflict();
        }
        return { requestId: row.id as string, delivered: row.pbos_delivery_state === "DELIVERED"
          ? (Array.isArray(row.provenance) ? row.provenance.filter((value): value is string => typeof value === "string") : [])
          : undefined };
      },
      async claimDispatch(requestId) {
        const { data, error } = await supabase.rpc("claim_application_support_dispatch", { target: requestId });
        if (error) throw new Error(error.message);
        return data === true;
      },
      async markDelivered(input) {
        const updated = await supabase.from("application_support_requests").update({ pbos_delivery_state: "DELIVERED",
          provenance: input.provenance, updated_at: new Date().toISOString() }).eq("id", input.requestId).eq("scholar_id", input.scholarId);
        if (updated.error) throw new Error(updated.error.message);
      }
    }, {
      registerIdentity: (userId, role) => connector.registerIdentity(userId, role),
      async publishRequest(identity, input) {
        const response = await client.send("PUBLISH_LIFECYCLE_EVENT", { connectorId: "PLAYBOOK-CONNECTOR-001",
          domainRegistrationId: "PLAYBOOK-SCHOLAR-REGISTRATION-001", identityMappingId: identity.mappingId,
          correlationId: input.correlationId, purpose: "Publish an approved application support request.", payload: {
            eventType: "APPLICATION_SUPPORT_REQUESTED", schemaVersion: "1.0.0", requestId: input.requestId,
            applicationWorkspaceId: input.workspaceId, supportRelationshipId: input.relationshipId, category: input.category
          } }, input.correlationId, input.correlationId);
        if (!response.success) throw new Error(response.error.message); return response.provenance;
      }
    });
    const output = await service.request({ role, actorId: user.id, scholarId: user.id, workspaceId,
      relationship: { relationshipId: relationship.data.id as string, scholarId: relationship.data.scholar_id as string,
        supporterId: relationship.data.supporter_id as string | null, supporterEmail: relationship.data.supporter_email as string,
        status: relationship.data.status as string, permissions: relationship.data.permissions as string[] },
      category, summary, approvalId: required("PBOS_SUPPORT_REQUEST_APPROVAL_ID"),
      idempotencyKey: user.id + ":" + requestId });
    return privateResponse({ ok: true, request: output }, {
      status: output.state === "DELIVERY_UNCONFIRMED" ? 202 : 201,
    });
  } catch (error) {
    if (error instanceof SupportRequestConflict) {
      return privateResponse({ error: "This request ID belongs to a different submission." }, { status: 409 });
    }
    return privateResponse({ error: "Support request failed." }, { status: 500 });
  }
}
