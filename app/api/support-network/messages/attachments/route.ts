import type { NextRequest } from "next/server";
import { privateResponse } from "@/lib/pbos/private-response";
import { requireUser } from "@/lib/supabase/server";

const BUCKET = "pbos-message-attachments";
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/plain",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

function safeName(value: string) {
  const cleaned = value.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return (cleaned || "attachment").slice(0, 120);
}

const unavailable = () => privateResponse({error:"Attachment unavailable. Refresh the conversation."}, {status:503});
const missing = () => privateResponse({error:"Attachment not found or no longer authorized."}, {status:404});
const changed = () => privateResponse({error:"Refresh the conversation before accessing files."}, {status:403});

// Headers bind the UI selection to the authenticated request. RLS remains authoritative.
function selection(request: NextRequest, userId: string) {
  if (request.headers.get("X-Playbook-Viewer") !== userId) return null;
  return request.headers.get("X-Playbook-Conversation");
}

function scopedPath(path: string, conversation: string, uploader: string) {
  const parts = path.split("/");
  return parts.length === 3 && parts[0] === conversation && parts[1] === uploader &&
    !!parts[2] && ![".", ".."].includes(parts[2]);
}

async function requireConversationAccess(
  supabase: Awaited<ReturnType<typeof requireUser>>["supabase"],
  conversationId: string,
) {
  const conversation = await supabase
    .from("pbos_conversations")
    .select("id,relationship_id,status")
    .eq("id", conversationId)
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (conversation.error) throw new Error(conversation.error.message);
  if (conversation.data?.id !== conversationId) return null;
  return conversation.data;
}

export async function POST(request: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });

    const selected = selection(request, user.id);
    if (!selected) return changed();
    const form = await request.formData().catch(() => null);
    if (!form) return privateResponse({error:"Select a file to upload."}, {status:400});
    const conversationId = String(form.get("conversationId") ?? "");
    const file = form.get("file");
    if (!conversationId || !(file instanceof File)) {
      return privateResponse({ error: "Conversation and file are required." }, { status: 400 });
    }
    if (selected !== conversationId) return changed();
    if (!ALLOWED_TYPES.has(file.type)) {
      return privateResponse({ error: "This file type is not allowed." }, { status: 415 });
    }
    if (file.size < 1 || file.size > MAX_BYTES) {
      return privateResponse({ error: "Attachments must be between 1 byte and 10 MB." }, { status: 413 });
    }
    if (!await requireConversationAccess(supabase, conversationId)) {
      return privateResponse({ error: "An active authorized conversation is required." }, { status: 403 });
    }

    const storagePath = `${conversationId}/${user.id}/${crypto.randomUUID()}-${safeName(file.name)}`;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const uploaded = await supabase.storage.from(BUCKET).upload(storagePath, bytes, {
      contentType: file.type,
      upsert: false,
    });
    if (uploaded.error) throw new Error(uploaded.error.message);

    const metadata = await supabase.from("pbos_message_attachments").insert({
      conversation_id: conversationId,
      uploader_id: user.id,
      storage_path: storagePath,
      original_name: file.name.slice(0, 180),
      mime_type: file.type,
      byte_size: file.size,
    }).select("id,conversation_id,message_id,original_name,mime_type,byte_size,created_at").single();

    if (metadata.error || !metadata.data) {
      await supabase.storage.from(BUCKET).remove([storagePath]);
      throw new Error(metadata.error?.message ?? "Attachment metadata could not be persisted.");
    }

    const {id, conversation_id, message_id, original_name, mime_type, byte_size, created_at} = metadata.data;
    if (!id || conversation_id !== conversationId || message_id !== null ||
        byte_size !== file.size || mime_type !== file.type) return unavailable();
    return privateResponse({
      attachment:{id, conversation_id, message_id, original_name, mime_type, byte_size, created_at},
    }, { status: 201 });
  } catch {
    return unavailable();
  }
}

export async function GET(request: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });
    const attachmentId = request.nextUrl.searchParams.get("attachmentId") ?? "";
    if (!attachmentId) return privateResponse({ error: "Attachment identifier is required." }, { status: 400 });

    const conversationId = selection(request, user.id);
    const messageId = request.headers.get("X-Playbook-Message");
    if (!conversationId || !messageId) return changed();

    async function visibleFile() {
      const result = await supabase.from("pbos_message_attachments")
        .select("id,conversation_id,message_id,uploader_id,storage_path,original_name,mime_type,byte_size")
        .eq("id", attachmentId).eq("conversation_id", conversationId).eq("message_id", messageId).maybeSingle();
      if (result.error) throw new Error("Attachment lookup failed.");
      const file = result.data;
      if (!file || file.id !== attachmentId || file.conversation_id !== conversationId ||
          file.message_id !== messageId || !file.uploader_id ||
          !scopedPath(file.storage_path, file.conversation_id, file.uploader_id)) return null;
      return result;
    }
    const attachment = await visibleFile();
    if (!attachment?.data) return missing();
    const signed = await supabase.storage.from(BUCKET).createSignedUrl(attachment.data.storage_path, 60);
    if (signed.error || !signed.data?.signedUrl) return unavailable();
    const current = await visibleFile();
    if (!current?.data || current.data.storage_path !== attachment.data.storage_path) return missing();
    return privateResponse({
      attachment: {
        id: attachment.data.id,
        conversation_id: conversationId,
        message_id: messageId,
        original_name: attachment.data.original_name,
        mime_type: attachment.data.mime_type,
        byte_size: attachment.data.byte_size,
      },
      signedUrl: signed.data.signedUrl,
      expiresIn: 60,
    });
  } catch {
    return unavailable();
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });
    const attachmentId = request.nextUrl.searchParams.get("attachmentId") ?? "";
    const conversationId = selection(request, user.id);
    if (!conversationId) return changed();
    if (!attachmentId) return missing();
    const attachment = await supabase.from("pbos_message_attachments")
      .select("id,conversation_id,storage_path,message_id,uploader_id")
      .eq("id", attachmentId).eq("conversation_id", conversationId).eq("uploader_id", user.id).maybeSingle();
    if (attachment.error) return unavailable();
    const file = attachment.data;
    if (!file || file.id !== attachmentId || file.conversation_id !== conversationId ||
        file.uploader_id !== user.id || !scopedPath(file.storage_path, conversationId, user.id)) return missing();
    if (file.message_id !== null) return privateResponse({ error: "Sent attachments cannot be removed from message history." }, { status: 409 });

    const removed = await supabase.storage.from(BUCKET).remove([file.storage_path]);
    if (removed.error || removed.data?.length !== 1) return unavailable();
    const deleted = await supabase.from("pbos_message_attachments").delete()
      .eq("id", attachmentId).eq("conversation_id", conversationId).eq("uploader_id", user.id)
      .is("message_id", null).select("id").maybeSingle();
    if (deleted.error) return unavailable();
    if (deleted.data?.id !== attachmentId) {
      return privateResponse({error:"Could not confirm removal. Refresh the conversation."}, {status:409});
    }
    return privateResponse({ok:true, attachmentId, conversationId});
  } catch {
    return unavailable();
  }
}
