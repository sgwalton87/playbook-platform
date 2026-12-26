import type { NextRequest } from "next/server";
import { privateResponse } from "@/lib/pbos/private-response";
import { requireUser } from "@/lib/supabase/server";
import { messagingAction, normalizeGovernedMessage } from "@/lib/pbos/governed-messaging";
import { PlaybookIdentityMapper } from "@/pbos/connector/identity-mapper";
import { PlaybookPbosRuntimeClient } from "@/pbos/connector/pbos-runtime-client";
import { SignedPlaybookPbosTransport } from "@/pbos/connector/signed-server-transport";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error("Missing protected server configuration: " + name);
  return value;
}

type RequestSupabase = Awaited<ReturnType<typeof requireUser>>["supabase"];

type GroupRow = { id: string; name: string; description: string | null; is_private: boolean | null };

async function publishGroupMessage(userId: string, messageId: string, conversationId: string, groupId: string, requestId: string, attachmentIds: string[]) {
  const identity = new PlaybookIdentityMapper().mapSupabaseIdentity(userId, "SCHOLAR");
  const key = userId + ":" + requestId;
  const client = new PlaybookPbosRuntimeClient(new SignedPlaybookPbosTransport(required("PBOS_API_URL"), {
    organizationId: required("PBOS_ORGANIZATION_ID"),
    connectorId: required("PBOS_CONNECTOR_ID"),
    keyId: required("PBOS_CONNECTOR_KEY_ID"),
    secretBase64: required("PBOS_CONNECTOR_SECRET_BASE64"),
  }));
  const response = await client.send("PUBLISH_LIFECYCLE_EVENT", {
    connectorId: "PLAYBOOK-CONNECTOR-001",
    domainRegistrationId: "PLAYBOOK-SCHOLAR-REGISTRATION-001",
    identityMappingId: identity.mappingId,
    correlationId: key,
    purpose: "Publish an authorized Group message.",
    payload: {
      eventType: "GROUP_MESSAGE_SENT",
      schemaVersion: "1.0.0",
      messageId,
      conversationId,
      groupId,
      attachmentIds,
    },
  }, key, key);
  if (!response.success) throw new Error(response.error.message);
  return [identity.pbosIdentity.provenance, ...response.provenance];
}

async function loadGroupConversation(supabase: RequestSupabase, userId: string, conversationId: string) {
  const conversation = await supabase.from("pbos_conversations")
    .select("id,conversation_kind,group_id,status,created_at,updated_at")
    .eq("id", conversationId)
    .eq("conversation_kind", "group")
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (conversation.error) throw new Error(conversation.error.message);
  if (!conversation.data?.group_id) return null;

  const [groupResult, participantResult, messagesResult, attachmentsResult] = await Promise.all([
    supabase.from("groups").select("id,name,description,is_private").eq("id", conversation.data.group_id).maybeSingle(),
    supabase.from("pbos_conversation_participants").select("conversation_id,user_id,role,muted_at,blocked_at,last_read_at")
      .eq("conversation_id", conversationId).eq("user_id", userId).maybeSingle(),
    supabase.from("pbos_messages").select("id,conversation_id,sender_id,body,delivery_state,moderation_state,reported_at,created_at")
      .eq("conversation_id", conversationId).order("created_at", { ascending: true }),
    supabase.from("pbos_message_attachments").select("id,conversation_id,message_id,original_name,mime_type,byte_size,created_at")
      .eq("conversation_id", conversationId).not("message_id", "is", null).order("created_at", { ascending: true }),
  ]);
  if (groupResult.error) throw new Error(groupResult.error.message);
  if (participantResult.error) throw new Error(participantResult.error.message);
  if (messagesResult.error) throw new Error(messagesResult.error.message);
  if (attachmentsResult.error) throw new Error("Group conversations could not be loaded.");
  if (!groupResult.data || !participantResult.data) return null;
  const deadline = await supabase.rpc("get_supervised_group_inbox_deadline", { p_conversation_id: conversationId });
  if (deadline.error) throw new Error("Group conversations could not be loaded.");
  // Only SQL NULL represents an ordinary group without a supervised deadline.
  if (deadline.data !== null && (typeof deadline.data !== "string" ||
      !(Date.parse(deadline.data) > Date.now()))) return null;

  const messages = (messagesResult.data ?? []).map(message => ({
    ...message,
    attachments: (attachmentsResult.data ?? []).filter(item => item.message_id === message.id),
  }));
  const unreadCount = messages.filter(message => message.sender_id !== userId
    && (!participantResult.data?.last_read_at || message.created_at > participantResult.data.last_read_at)).length;

  return {
    ...conversation.data,
    group: groupResult.data as GroupRow,
    participant: participantResult.data,
    unreadCount,
    authorizedUntil: deadline.data as string | null,
    messages,
  };
}

export async function GET() {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });

    const memberships = await supabase.from("group_members").select("group_id").eq("profile_id", user.id);
    if (memberships.error) throw new Error(memberships.error.message);
    const groupIds = [...new Set((memberships.data ?? []).map(item => String(item.group_id)))];
    if (!groupIds.length) return privateResponse({ conversations: [] });

    const conversations = await supabase.from("pbos_conversations")
      .select("id").eq("conversation_kind", "group").eq("status", "ACTIVE").in("group_id", groupIds)
      .order("updated_at", { ascending: false });
    if (conversations.error) throw new Error(conversations.error.message);

    const loaded = await Promise.all((conversations.data ?? []).map(item => loadGroupConversation(supabase, user.id, item.id)));
    return privateResponse({ conversations: loaded.filter(Boolean) });
  } catch {
    return privateResponse({ error: "Group conversations could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });
    const body = await request.json().catch(() => null) as { action?: unknown; groupId?: unknown; conversationId?: unknown; body?: unknown; requestId?: unknown; attachmentIds?: unknown };
    if (!body || typeof body !== "object") return privateResponse({ error: "Invalid request." }, { status: 400 });
    const action = String(body.action ?? "OPEN").toUpperCase();

    if (action === "OPEN") {
      const groupId = String(body.groupId ?? "");
      if (!groupId) return privateResponse({ error: "Group identifier is required." }, { status: 400 });
      const ensured = await supabase.rpc("ensure_group_conversation", { requested_group_id: groupId });
      if (ensured.error || !ensured.data) return privateResponse({ error: "Group conversation could not be opened." }, { status: 403 });
      const conversation = await loadGroupConversation(supabase, user.id, String(ensured.data));
      if (!conversation) return privateResponse({ error: "Group conversation is no longer authorized." }, { status: 403 });
      return privateResponse({ conversation });
    }

    if (action === "REOPEN_HISTORY") {
      const conversationId = String(body.conversationId ?? "");
      if (!conversationId) return privateResponse({ error: "Conversation identifier is required." }, { status: 400 });
      const reopened = await supabase.rpc("reopen_group_message_history", { p_conversation_id: conversationId });
      if (reopened.error) return privateResponse({ error: "Group history is unavailable." }, { status: 403 });
      return privateResponse({ ok: true });
    }

    if (action !== "SEND") return privateResponse({ error: "Unsupported Group messaging action." }, { status: 400 });
    const { conversationId, requestId, attachmentIds = [] } = body;
    if (typeof conversationId !== "string" || !conversationId.trim() ||
        typeof requestId !== "string" || !requestId.trim() || typeof body.body !== "string" ||
        !Array.isArray(attachmentIds) || attachmentIds.length > 5 ||
        attachmentIds.some(id => typeof id !== "string" || !id.trim()) ||
        new Set(attachmentIds).size !== attachmentIds.length) {
      return privateResponse({ error: "Check your message and choose up to five different attachments." }, { status: 400 });
    }
    let normalized: string;
    try {
      normalized = normalizeGovernedMessage(body.body);
    } catch {
      return privateResponse({ error: "Enter a message between 1 and 2,000 characters." }, { status: 400 });
    }

    const authorized = await loadGroupConversation(supabase, user.id, conversationId);
    if (!authorized?.group_id) return privateResponse({ error: "Current group membership is required." }, { status: 403 });
    if (authorized.participant?.blocked_at) return privateResponse({ error: "Conversation is blocked for this participant." }, { status: 403 });

    const idempotencyKey = user.id + ":" + requestId;
    const staged = await supabase.from("pbos_messages").upsert({
      conversation_id: conversationId,
      scholar_id: null,
      sender_id: user.id,
      body: normalized,
      idempotency_key: idempotencyKey,
      delivery_state: "PENDING",
      moderation_state: "VISIBLE",
      provenance: [{ source: "playbook-group", groupId: authorized.group_id, conversationId }],
    }, { onConflict: "idempotency_key", ignoreDuplicates: true })
      .select("id,conversation_id,sender_id,body,created_at").maybeSingle();
    if (staged.error) throw new Error(staged.error.message);

    const message = staged.data;
    if (!message) {
      // A key is unique across all of this sender's conversations. Never attach
      // files, publish or finalize a second time on a duplicate request.
      const conflict = () => privateResponse({
        error: "This request is already in use. Refresh the conversation to check delivery.",
      }, { status: 409 });
      const existing = await supabase.from("pbos_messages").select("id,conversation_id,sender_id,body,delivery_state,moderation_state")
        .eq("idempotency_key", idempotencyKey).eq("conversation_id", conversationId).eq("sender_id", user.id).maybeSingle();
      if (existing.error) throw new Error("Message status unavailable.");
      const prior = existing.data;
      if (!prior || prior.conversation_id !== conversationId || prior.sender_id !== user.id ||
          prior.body !== normalized || prior.delivery_state !== "DELIVERED" || prior.moderation_state !== "VISIBLE") {
        return conflict();
      }
      const current = await loadGroupConversation(supabase, user.id, conversationId);
      if (!current || current.participant.blocked_at) {
        return privateResponse({ error: "Group conversation is unavailable." }, { status: 403 });
      }
      const visible = current.messages.find(item => item.id === prior.id);
      if (!visible || visible.sender_id !== user.id || visible.conversation_id !== conversationId ||
          visible.body !== normalized || visible.delivery_state !== "DELIVERED" ||
          visible.moderation_state !== "VISIBLE" || visible.attachments.length !== attachmentIds.length ||
          visible.attachments.some(file => !attachmentIds.includes(file.id))) return conflict();
      return privateResponse({ conversation: current });
    }

    if (!message.id || message.conversation_id !== conversationId ||
        message.sender_id !== user.id || message.body !== normalized) {
      throw new Error("Message staging could not be confirmed.");
    }

    if (attachmentIds.length) {
      const bound = await supabase.from("pbos_message_attachments").update({ message_id: message.id }).in("id", attachmentIds)
        .eq("conversation_id", conversationId).eq("uploader_id", user.id).is("message_id", null).select("id");
      if (bound.error) throw new Error(bound.error.message);
      if ((bound.data ?? []).length !== attachmentIds.length) throw new Error("One or more attachments are missing, already sent, or no longer authorized.");
    }

    const provenance = await publishGroupMessage(user.id, message.id, conversationId, authorized.group_id, requestId, attachmentIds);
    const delivered = await supabase.rpc("finalize_governed_message_delivery", {
      p_message_id: message.id,
      p_provenance: provenance,
    });
    const receipt = delivered.data;
    if (delivered.error || receipt?.id !== message.id || receipt.sender_id !== user.id ||
        receipt.conversation_id !== conversationId || receipt.body !== normalized || receipt.delivery_state !== "DELIVERED") {
      throw new Error("Message delivery could not be confirmed.");
    }

    const conversation = await loadGroupConversation(supabase, user.id, conversationId);
    if (!conversation || conversation.participant.blocked_at) {
      return privateResponse({ error: "The message was delivered, but the conversation is no longer available." }, { status: 403 });
    }
    return privateResponse({ conversation }, { status: 201 });
  } catch {
    return privateResponse({ error: "We couldn’t confirm this action. Refresh the conversation before trying again." }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });
    const body = await request.json().catch(() => null) as { action?: unknown; conversationId?: unknown; messageId?: unknown };
    let action: ReturnType<typeof messagingAction>;
    try {
      action = messagingAction(String(body?.action ?? ""));
    } catch {
      return privateResponse({ error: "Choose a valid messaging action." }, { status: 400 });
    }
    const conversationId = String(body.conversationId ?? "");
    if (!await loadGroupConversation(supabase, user.id, conversationId)) {
      return privateResponse({ error: "Current group membership is required." }, { status: 403 });
    }

    const now = new Date().toISOString();
    if (action === "REPORT") {
      const reported = await supabase.rpc("report_governed_message", {
        p_message_id: String(body.messageId ?? ""),
        p_conversation_id: conversationId,
      });
      if (reported.error) throw new Error(reported.error.message);
      if (!reported.data) return privateResponse({ error: "Message not found." }, { status: 404 });
    } else {
      const values = action === "READ" ? { last_read_at: now }
        : action === "MUTE" ? { muted_at: now }
          : action === "UNMUTE" ? { muted_at: null }
            : action === "BLOCK" ? { blocked_at: now }
              : { blocked_at: null };
      const updated = await supabase.from("pbos_conversation_participants").update(values)
        .eq("conversation_id", conversationId).eq("user_id", user.id);
      if (updated.error) throw new Error(updated.error.message);
    }

    return privateResponse({ ok: true, action });
  } catch {
    return privateResponse({ error: "We couldn’t confirm this action. Refresh the conversation before trying again." }, { status: 503 });
  }
}
