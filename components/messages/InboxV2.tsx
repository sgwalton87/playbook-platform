"use client";

import { ChangeEvent, FormEvent, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { VerifiedViewerContext } from "@/components/auth/verified-viewer";
import { supabase } from "@/lib/supabaseClient";
import { scheduleAuthorizationDeadline } from "@/lib/messages/authorization-deadline";
import { SupervisedGroupChoices, useGroupChoiceChange } from "@/components/messages/SupervisedGroupChoices";
import { PlaybookHero, PlaybookPage, PlaybookPill } from "@/components/ui";

type Attachment = { id: string; conversation_id?: string; original_name: string; mime_type: string; byte_size: number; message_id?: string | null };
type Message = { id: string; sender_id: string; body: string; delivery_state: string; moderation_state: string; created_at: string; attachments?: Attachment[] };
type Peer = { id?: string; username?: string | null; full_name?: string | null; first_name?: string | null; last_name?: string | null };
type Group = { id: string; name: string; description?: string | null; is_private?: boolean | null };
type Conversation = {
  id: string;
  status: string;
  conversation_kind?: "support" | "network" | "group";
  unreadCount: number;
  authorizedUntil?: string | null;
  messages: Message[];
  relationship?: { id?: string; supporter_email?: string; relationship?: string };
  peer?: Peer | null;
  group?: Group | null;
  participant?: { muted_at?: string | null };
};
type BlockState = {
  peerId: string;
  blockedByMe: boolean;
  blockedByPeer: boolean;
  messagingBlocked: boolean;
};
type ReportTarget = {
  userId: string;
  label: string;
  sourceMessageId?: string;
};
type ConversationResponse = { conversations?: Conversation[]; error?: string };
type ReceiptResponse = { conversationId?: string; currentUserId?: string; receipts?: Record<string, number>; readAt?: string; error?: string };
type BlockStateResponse = { states?: Record<string, BlockState>; error?: string };

const REPORT_REASONS = [
  "Harassment or bullying",
  "Spam or scam",
  "Impersonation",
  "Threats or unsafe behavior",
  "Other",
] as const;

async function fetchSupportConversations(): Promise<Conversation[]> {
  const response = await fetch("/api/support-network/messages", { cache: "no-store" });
  const result = await response.json() as ConversationResponse;
  if (!response.ok) throw new Error(result.error ?? "Inbox could not be loaded.");
  return (result.conversations ?? []).map(item => ({ ...item, conversation_kind: "support" }));
}

async function fetchNetworkConversations(): Promise<Conversation[]> {
  const response = await fetch("/api/network/messages", { cache: "no-store" });
  const result = await response.json() as ConversationResponse;
  if (!response.ok) throw new Error(result.error ?? "Network conversations could not be loaded.");
  return (result.conversations ?? []).map(item => ({ ...item, conversation_kind: "network" }));
}

async function fetchGroupConversations(): Promise<Conversation[]> {
  const response = await fetch("/api/groups/messages", { cache: "no-store" });
  const result = await response.json() as ConversationResponse;
  if (!response.ok) throw new Error(result.error ?? "Group conversations could not be loaded.");
  return (result.conversations ?? []).map(item => ({ ...item, conversation_kind: "group" }));
}

async function openNetworkConversation(peerId: string): Promise<Conversation> {
  const response = await fetch("/api/network/messages", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "OPEN", peerId }),
  });
  const result = await response.json() as { conversation?: Conversation; error?: string };
  if (!response.ok || !result.conversation) throw new Error(result.error ?? "Network conversation could not be opened.");
  return { ...result.conversation, conversation_kind: "network" };
}

async function openGroupConversation(groupId: string): Promise<Conversation> {
  const response = await fetch("/api/groups/messages", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "OPEN", groupId }),
  });
  const result = await response.json() as { conversation?: Conversation; error?: string };
  if (!response.ok || !result.conversation) throw new Error(result.error ?? "Group conversation could not be opened.");
  return { ...result.conversation, conversation_kind: "group" };
}

async function fetchConversationBlockStates(conversations: Conversation[]) {
  const ids = conversations.filter(item => item.conversation_kind !== "group").map(item => item.id);
  const states: Record<string, BlockState> = {};
  for (let index = 0; index < ids.length; index += 100) {
    const params = new URLSearchParams();
    for (const id of ids.slice(index, index + 100)) params.append("conversationId", id);
    const response = await fetch(`/api/trust/block?${params.toString()}`, { cache: "no-store" });
    const result = await response.json() as BlockStateResponse;
    if (!response.ok) throw new Error(result.error ?? "Messaging safety state could not be loaded.");
    Object.assign(states, result.states ?? {});
  }
  return states;
}

async function confirmedCounts(response: Response, viewer: string, conversation: string, marking = false) {
  if (!response.ok) throw new Error();
  const result = await response.json() as ReceiptResponse;
  if (result?.currentUserId !== viewer || result.conversationId !== conversation ||
      !result.receipts || typeof result.receipts !== "object" || Array.isArray(result.receipts) ||
      Object.values(result.receipts).some(count => !Number.isSafeInteger(count) || count < 0) ||
      (marking && (typeof result.readAt !== "string" || !Number.isFinite(Date.parse(result.readAt))))) {
    throw new Error();
  }
  return result.receipts;
}

function authorizationExpired(deadline?: string | null) {
  return deadline != null && !(Date.parse(deadline) > Date.now());
}

function bytesLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function peerName(peer?: Peer | null) {
  return peer?.full_name
    || [peer?.first_name, peer?.last_name].filter(Boolean).join(" ")
    || peer?.username
    || "Network connection";
}

function conversationLabel(conversation: Conversation) {
  if (conversation.conversation_kind === "network") return `Network ${peerName(conversation.peer)}`;
  if (conversation.conversation_kind === "group") return `Group ${conversation.group?.name ?? "Playbook group"}`;
  return `${conversation.relationship?.relationship ?? "Support"} ${conversation.relationship?.supporter_email ?? "Scholar"}`;
}

export default function InboxV2() {
  const viewerId = useContext(VerifiedViewerContext);
  return viewerId ? <ViewerInbox key={viewerId} viewerId={viewerId}/> : <p role="status">Checking your account…</p>;
}

function ViewerInbox({viewerId}: {viewerId:string}) {
  const searchParams = useSearchParams();
  const requestedPeerId = searchParams.get("peer") ?? "";
  const requestedSupportId = searchParams.get("support") ?? "";
  const requestedGroupId = searchParams.get("group") ?? "";
  const [directConversations, setDirectConversations] = useState<Conversation[]>([]);
  const [consentRevision, setConsentRevision] = useState(0);
  const [groupRealtimeViewer, setGroupRealtimeViewer] = useState<string | null>(null);
  const [groupConversations, setGroupConversations] = useState<Conversation[]>([]);
  const groupReady = Boolean(viewerId && viewerId === groupRealtimeViewer);
  const conversations = useMemo(() => groupReady
    ? [...directConversations, ...groupConversations]
    : directConversations, [directConversations, groupConversations, groupReady]);
  const groupBoundary = useRef({ generation: 0, subscribed: false, paused: false, openedGroup: "" });
  const receiptGeneration = useRef(0);
  const [activeId, setActiveId] = useState("");
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [staged, setStaged] = useState<Attachment[]>([]);
  const [status, setStatus] = useState("Loading governed conversations…");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const currentUserId = viewerId;
  const [marking, setMarking] = useState(false);
  const markPending = useRef(false);
  const [receiptCounts, setReceiptCounts] = useState<Record<string, number>>({});
  const [blockStates, setBlockStates] = useState<Record<string, BlockState>>({});
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [reportDetail, setReportDetail] = useState("");
  const [reporting, setReporting] = useState(false);
  const active = activeId ? conversations.find(item => item.id === activeId) : conversations[0];
  const activeGroupSelected = useRef(false);
  useEffect(() => {
    if (active) activeGroupSelected.current = active.conversation_kind === "group";
  }, [active]);
  const activeBlockState = active ? blockStates[active.id] : undefined;
  const messagingBlocked = active?.conversation_kind !== "group" && Boolean(activeBlockState?.messagingBlocked);
  // A later visit to the same conversation is a different editing session.
  // Discard old completions even if an HTTP adapter ignores cancellation.
  const scope = JSON.stringify([active?.id, messagingBlocked, active?.conversation_kind === "group" ? consentRevision : null]);
  const [draftScope, setDraftScope] = useState(scope);
  const draftEpoch = useRef(0);
  const [removing, setRemoving] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<string[]>([]);
  const recipient = activeId || active?.id || "";
  const [draftRecipient, setDraftRecipient] = useState(recipient);
  if (recipient !== draftRecipient) {
    setDraftRecipient(recipient);
    setBody("");
  }
  if (scope !== draftScope) {
    setDraftScope(scope);
    setMarking(false);
    setReceiptCounts({});
    setUnconfirmed([]);
    setStaged([]);
    setUploading(false);
    setRemoving(false);
    setSending(false);
    setError("");
  }
  useLayoutEffect(() => () => {
    draftEpoch.current++;
    receiptGeneration.current++;
    markPending.current = false;
  }, [scope]);
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const filteredConversations = useMemo(() => {
    if (!normalizedSearch) return conversations;
    return conversations.filter(conversation => {
      const label = conversationLabel(conversation).toLocaleLowerCase();
      const messageMatch = conversation.messages.some(message => message.body.toLocaleLowerCase().includes(normalizedSearch));
      return label.includes(normalizedSearch) || messageMatch;
    });
  }, [conversations, normalizedSearch]);

  const loadReceipts = useCallback(async (conversationId: string) => {
    if (markPending.current) return;
    const ticket = ++receiptGeneration.current;
    try {
      const response = await fetch(`/api/messages/read-receipts?conversationId=${encodeURIComponent(conversationId)}`, {
        cache:"no-store", headers:{"X-Playbook-Viewer":viewerId},
      });
      const counts = await confirmedCounts(response, viewerId, conversationId);
      if (ticket === receiptGeneration.current) setReceiptCounts(counts);
    } catch {
      if (ticket === receiptGeneration.current) setReceiptCounts({});
    }
  }, [viewerId]);

  const load = useCallback(async () => {
    const [support, existingNetwork] = await Promise.all([
      fetchSupportConversations(),
      fetchNetworkConversations(),
    ]);
    let network: Conversation | null = null;
    if (requestedPeerId) network = await openNetworkConversation(requestedPeerId);

    const byId = new Map<string, Conversation>();
    for (const item of [...support, ...existingNetwork]) byId.set(item.id, item);
    if (network) byId.set(network.id, network);
    const combined = [...byId.values()];
    const nextBlockStates = await fetchConversationBlockStates(combined);

    setDirectConversations(combined);
    setBlockStates(nextBlockStates);
    const requestedSupport = combined.find(item => item.conversation_kind === "support" && item.relationship?.id === requestedSupportId);
    setActiveId(current => network?.id || requestedSupport?.id || current || (!requestedGroupId ? combined[0]?.id : "") || "");
    setStatus(combined.length ? "Governed messages are current." : "No governed conversations yet.");
  }, [requestedGroupId, requestedPeerId, requestedSupportId]);

  const loadGroups = useCallback(async () => {
    const boundary = groupBoundary.current;
    const ticket = ++boundary.generation;
    if (boundary.paused || !boundary.subscribed || document.hidden || !navigator.onLine) return;
    try {
      const freshGroups = await fetchGroupConversations();
      if (ticket !== boundary.generation) return;
      let requested = freshGroups.find(item => item.group?.id === requestedGroupId);
      const selectRequested = Boolean(requestedGroupId && boundary.openedGroup !== requestedGroupId);
      if (!requested && selectRequested) {
        requested = await openGroupConversation(requestedGroupId);
        if (ticket !== boundary.generation) return;
        freshGroups.push(requested);
      }
      setGroupConversations(freshGroups.filter(group => !group.authorizedUntil || Date.parse(group.authorizedUntil) > Date.now()));
      if (requested && selectRequested) {
        boundary.openedGroup = requestedGroupId;
        setActiveId(requested.id);
      }
    } catch {
      if (ticket === boundary.generation) setGroupConversations([]);
    }
  }, [requestedGroupId]);

  const clearGroups = useCallback(() => {
    groupBoundary.current.generation++;
    setConsentRevision(revision => revision + 1);
    setGroupConversations([]);
    if (activeGroupSelected.current) {
      draftEpoch.current++;
      receiptGeneration.current++;
      setReceiptCounts({});
      setStaged([]);
      setReportTarget(null);
      setReportReason("");
      setReportDetail("");
    }
  }, []);

  const refreshGroups = useCallback(() => {
    clearGroups();
    void loadGroups();
  }, [clearGroups, loadGroups]);

  const change = useGroupChoiceChange(viewerId, consentRevision, () => {
    groupBoundary.current.paused = true;
    if (activeGroupSelected.current) setBody("");
    clearGroups();
  }, () => {
    groupBoundary.current.paused = false;
    void loadGroups();
  });

  useEffect(() => {
    if (!viewerId) return;
    const boundary = groupBoundary.current;
    let activeSubscription = true;
    function refresh() {
      if (!activeSubscription) return;
      refreshGroups();
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) refresh();
    }
    const filter = { schema: "public", table: "group_inbox_invalidations", filter: `viewer_id=eq.${viewerId}` };
    // A joined socket alone cannot tell us when group access is withdrawn.
    let joined = false;
    let listening = false;
    function reconcile() {
      if (!activeSubscription) return;
      const ready = joined && listening;
      if (boundary.subscribed === ready) return;
      boundary.subscribed = ready;
      setGroupRealtimeViewer(ready ? viewerId : null);
      refresh();
    }
    const channel = supabase.channel(`group-inbox:${viewerId}`)
      .on("postgres_changes", { ...filter, event: "INSERT" }, refresh)
      .on("postgres_changes", { ...filter, event: "UPDATE" }, refresh)
      .on("system", {}, (message: unknown) => {
        if (!message || typeof message !== "object" || !("extension" in message) ||
            message.extension !== "postgres_changes") return;
        listening = "status" in message && message.status === "ok";
        reconcile();
      })
      .subscribe(status => {
        joined = status === "SUBSCRIBED";
        if (!joined) listening = false;
        reconcile();
      });
    window.addEventListener("focus", refresh);
    window.addEventListener("offline", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("pagehide", clearGroups);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      activeSubscription = false;
      boundary.subscribed = false;
      setGroupRealtimeViewer(null);
      boundary.generation++;
      void supabase.removeChannel(channel);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("offline", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("pagehide", clearGroups);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [clearGroups, refreshGroups, viewerId]);

  useEffect(() => {
    const deadlines = groupConversations.map(group => Date.parse(group.authorizedUntil ?? "")).filter(Number.isFinite);
    if (!deadlines.length) return;
    return scheduleAuthorizationDeadline(Math.min(...deadlines), refreshGroups);
  }, [groupConversations, refreshGroups]);

  useEffect(() => {
    let mounted = true;
    const timer = window.setTimeout(() => {
      void load().catch(cause => {
        if (mounted) {
          setError(cause instanceof Error ? cause.message : "Inbox could not be loaded.");
          setStatus("");
        }
      }).finally(() => {
        if (mounted) setLoading(false);
      });
    }, 0);
    return () => {
      mounted = false;
      window.clearTimeout(timer);
    };
  }, [load]);

  useEffect(() => {
    if (!active?.id) return;
    const timer = window.setTimeout(() => void loadReceipts(active.id), 0);
    return () => window.clearTimeout(timer);
  }, [active?.id, loadReceipts, scope]);

  function closeUserReport() {
    setReportTarget(null);
    setReportReason("");
    setReportDetail("");
  }

  function openUserReport(userId: string, label: string, sourceMessageId?: string) {
    setError("");
    setReportTarget({ userId, label, sourceMessageId });
    setReportReason("");
    setReportDetail("");
  }

  async function reload() {
    const epoch = draftEpoch.current;
    setLoading(true);
    setError("");
    try {
      await Promise.all([load(), loadGroups()]);
      if (epoch === draftEpoch.current && active?.id) await loadReceipts(active.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Inbox could not be loaded.");
      setStatus("");
    } finally {
      setLoading(false);
    }
  }

  async function reopenGroupHistory() {
    if (active?.conversation_kind !== "group") return;
    setError("");
    try {
      const response = await fetch("/api/groups/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "REOPEN_HISTORY", conversationId: active.id }),
      });
      if (!response.ok) throw new Error("Group history is unavailable.");
      await reload();
    } catch {
      setError("Group history is unavailable.");
    }
  }

  function fileHeaders(conversationId: string) {
    return { "X-Playbook-Viewer": viewerId, "X-Playbook-Conversation": conversationId };
  }

  async function uploadAttachment(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !active || messagingBlocked || sending || removing || uploading) return;
    if (staged.length >= 5) {
      setError("A message can include up to 5 attachments.");
      return;
    }
    const epoch = draftEpoch.current;
    setUploading(true);
    setError("");
    try {
      const form = new FormData();
      form.set("conversationId", active.id);
      form.set("file", file);
      const response = await fetch("/api/support-network/messages/attachments", {
        method:"POST", headers:fileHeaders(active.id), body:form, cache:"no-store",
      });
      const {attachment} = await response.json() as {attachment?: Attachment};
      if (epoch !== draftEpoch.current) return;
      if (!response.ok || !attachment?.id || attachment.conversation_id !== active.id ||
          attachment.message_id !== null || attachment.byte_size !== file.size || attachment.mime_type !== file.type) {
        setError(response.status === 413 || response.status === 415
          ? "Choose an allowed file type between 1 byte and 10 MB."
          : "We couldn’t confirm the attachment. Refresh the conversation.");
        return;
      }
      setStaged(current => [...current, attachment]);
    } catch {
      if (epoch === draftEpoch.current) setError("We couldn’t upload this attachment.");
    } finally {
      if (epoch === draftEpoch.current) setUploading(false);
    }
  }

  async function removeAttachment(attachmentId: string) {
    if (!active || removing || uploading || sending) return;
    const epoch = draftEpoch.current;
    setRemoving(true);
    setError("");
    try {
      const response = await fetch(`/api/support-network/messages/attachments?attachmentId=${encodeURIComponent(attachmentId)}`, {
        method:"DELETE", headers:fileHeaders(active.id), cache:"no-store",
      });
      const result = await response.json();
      if (epoch !== draftEpoch.current) return;
      if (!response.ok || result?.ok !== true || result.attachmentId !== attachmentId ||
          result.conversationId !== active.id) throw new Error();
      setStaged(current => current.filter(item => item.id !== attachmentId));
      setUnconfirmed(current => current.filter(id => id !== attachmentId));
      setStatus("Staged attachment removed.");
    } catch {
      if (epoch !== draftEpoch.current) return;
      setUnconfirmed(current => [...new Set([...current, attachmentId])]);
      setError("We couldn’t confirm removal. Retry or leave the file out of this message.");
    } finally {
      if (epoch === draftEpoch.current) setRemoving(false);
    }
  }

  async function openAttachment(attachmentId: string, messageId: string) {
    if (!active) return;
    const epoch = draftEpoch.current;
    setError("");
    try {
      const response = await fetch(`/api/support-network/messages/attachments?attachmentId=${encodeURIComponent(attachmentId)}`, {
        cache:"no-store", headers:{...fileHeaders(active.id),"X-Playbook-Message":messageId},
      });
      const result = await response.json();
      if (epoch !== draftEpoch.current) return;
      if (!response.ok || !result?.signedUrl || result.attachment?.id !== attachmentId ||
          result.attachment.conversation_id !== active.id || result.attachment.message_id !== messageId ||
          authorizationExpired(active.authorizedUntil)) throw new Error();
      const target = new URL(result.signedUrl);
      if (target.protocol !== "https:" &&
          !(target.protocol === "http:" && ["localhost","127.0.0.1"].includes(target.hostname))) throw new Error();
      window.open(target.href, "_blank", "noopener,noreferrer");
    } catch {
      if (epoch === draftEpoch.current) setError("Attachment unavailable. Refresh the conversation.");
    }
  }

  function endpointFor(conversation: Conversation) {
    return conversation.conversation_kind === "network"
      ? "/api/network/messages"
      : conversation.conversation_kind === "group"
        ? "/api/groups/messages"
        : "/api/support-network/messages";
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!active || !body.trim() || unconfirmed.length || messagingBlocked || uploading || sending || removing) return;
    const epoch = draftEpoch.current;
    setSending(true);
    setError("");
    try {
      const endpoint = endpointFor(active);
      const payload = active.conversation_kind === "network"
        ? { action: "SEND", conversationId: active.id, body, requestId: crypto.randomUUID(), attachmentIds: staged.map(item => item.id) }
        : active.conversation_kind === "group"
          ? { action: "SEND", conversationId: active.id, body, requestId: crypto.randomUUID(), attachmentIds: staged.map(item => item.id) }
          : { relationshipId: active.relationship?.id, conversationId: active.id, body, requestId: crypto.randomUUID(), attachmentIds: staged.map(item => item.id) };
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json() as { error?: string };
      if (epoch !== draftEpoch.current) return;
      if (!response.ok) throw new Error(result.error ?? "Message failed.");
      setBody("");
      setStaged([]);
      setStatus("Message delivered with PBOS provenance and governed attachment lineage.");
      await reload();
    } catch (cause) {
      if (epoch === draftEpoch.current) setError(cause instanceof Error ? cause.message : "Message failed.");
    } finally {
      if (epoch === draftEpoch.current) setSending(false);
    }
  }

  async function markRead() {
    if (!active || markPending.current) return;
    markPending.current = true;
    setMarking(true);
    setError("");
    const ticket = ++receiptGeneration.current;
    try {
      const response = await fetch("/api/messages/read-receipts", {
        method: "POST", cache:"no-store",
        headers: { "content-type": "application/json", "X-Playbook-Viewer":viewerId },
        body: JSON.stringify({ conversationId: active.id }),
      });
      const counts = await confirmedCounts(response, viewerId, active.id, true);
      if (ticket !== receiptGeneration.current) return;
      setReceiptCounts(counts);
      const update = active.conversation_kind === "group" ? setGroupConversations : setDirectConversations;
      update(items => items.map(item => item === active ? {...item, unreadCount:0} : item));
      setStatus("Conversation marked read.");
    } catch {
      if (ticket !== receiptGeneration.current) return;
      setReceiptCounts({});
      setError("We couldn’t confirm read status. Refresh the conversation.");
    } finally {
      if (ticket === receiptGeneration.current) {
        markPending.current = false;
        setMarking(false);
      }
    }
  }

  async function setUserBlock(blocked: boolean) {
    if (!active || active.conversation_kind === "group" || !activeBlockState?.peerId) return;
    setError("");
    const response = await fetch("/api/trust/block", {
      method: blocked ? "POST" : "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ blockedUserId: activeBlockState.peerId }),
    });
    const result = await response.json() as { error?: string };
    if (!response.ok) {
      setError(result.error ?? "Block setting could not be updated.");
      return;
    }
    setBody("");
    setStaged([]);
    setStatus(blocked
      ? "User blocked. Existing history remains available, but new one-to-one messages are stopped."
      : "User unblocked. Messaging is available again unless the other user has an active block.");
    await reload();
  }

  async function submitUserReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active || !reportTarget || !reportReason) return;
    setReporting(true);
    setError("");
    try {
      const response = await fetch("/api/trust/report", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          targetType: "profile",
          targetId: reportTarget.userId,
          conversationId: active.id,
          sourceMessageId: reportTarget.sourceMessageId,
          reason: reportReason,
          detail: reportDetail,
        }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "User report could not be submitted.");
      setStatus("Report submitted to Playbook Trust & Safety for human review. Reporting did not automatically block this user.");
      closeUserReport();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "User report could not be submitted.");
    } finally {
      setReporting(false);
    }
  }

  async function act(action: "READ" | "MUTE" | "UNMUTE" | "REPORT", messageId?: string) {
    if (!active) return;
    if (action === "READ") {
      await markRead();
      return;
    }
    setError("");
    const response = await fetch(endpointFor(active), {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, conversationId: active.id, messageId }),
    });
    const result = await response.json() as { error?: string };
    if (!response.ok) {
      setError(result.error ?? "Action failed.");
      return;
    }
    setStatus(action === "REPORT"
      ? "Message reported to Playbook Trust & Safety."
      : "Conversation safety setting updated.");
    await reload();
  }

  function deliveryLabel(message: Message) {
    if (!currentUserId || message.sender_id !== currentUserId) return message.delivery_state;
    const readCount = receiptCounts[message.id] ?? 0;
    if (readCount === 1) return "Seen";
    if (readCount > 1) return `Seen by ${readCount}`;
    return message.delivery_state;
  }

  return <PlaybookPage>
    <PlaybookHero
      eyebrow="Governed Messaging"
      title="Your conversations"
      subtitle="Support, connected-peer, and group messages share one governed service with private attachments, unread state, read receipts, safety controls, and PBOS provenance."
    />
    <p role="status" aria-live="polite" style={{ color: "#0F172A" }}>{loading ? "Loading…" : status}</p>
    {groupReady && <SupervisedGroupChoices key={`${viewerId}:${consentRevision}`} viewerId={viewerId} change={change} onChange={refreshGroups} />}
    {error && <p role="alert">{error} <button onClick={() => void reload()}>Retry</button></p>}
    <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", gap: 16, color: "#0F172A" }}>
      <aside aria-label="Conversations">
        <label htmlFor="conversation-search" style={{ display: "block", fontWeight: 600, marginBottom: 6 }}>Search conversations</label>
        <input
          id="conversation-search"
          type="search"
          value={search}
          onChange={event => setSearch(event.target.value)}
          placeholder="Search people, groups, or messages"
          maxLength={120}
          style={{ width: "100%", marginBottom: 12 }}
        />
        {!loading && normalizedSearch && filteredConversations.length === 0
          && <p role="status">No authorized conversations match “{search.trim()}”.</p>}
        {filteredConversations.map(conversation => <button
          key={conversation.id}
          onClick={() => {
            setActiveId(conversation.id);
            closeUserReport();
          }}
          aria-pressed={conversation.id === active?.id}
          style={{ display: "block", width: "100%", padding: 14, marginBottom: 8, textAlign: "left" }}
        >
          {conversation.conversation_kind === "network"
            ? <><strong>Network</strong> · {peerName(conversation.peer)}</>
            : conversation.conversation_kind === "group"
              ? <><strong>Group</strong> · {conversation.group?.name ?? "Playbook group"}</>
              : <><strong>{conversation.relationship?.relationship ?? "Support"}</strong> · {conversation.relationship?.supporter_email ?? "Scholar"}</>}
          {conversation.unreadCount > 0 && <PlaybookPill>{conversation.unreadCount} unread</PlaybookPill>}
        </button>)}
      </aside>
      <article style={{ color: "#0F172A" }}>
        {!loading && !active && <p style={{ color: "#0F172A" }}>No authorized conversation exists yet. Start from a connected Network member, an existing Playbook group, or an active support relationship.</p>}
        {active && <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button disabled={marking} onClick={() => void act("READ")}>Mark read</button>
            {active.conversation_kind === "group" &&
              <button onClick={() => void reopenGroupHistory()}>Reopen available group history</button>}
            <button onClick={() => void act(active.participant?.muted_at ? "UNMUTE" : "MUTE")}>
              {active.participant?.muted_at ? "Unmute" : "Mute"}
            </button>
            {active.conversation_kind !== "group" && activeBlockState?.peerId && <>
              <button onClick={() => void setUserBlock(!activeBlockState.blockedByMe)}>
                {activeBlockState.blockedByMe ? "Unblock user" : "Block user"}
              </button>
              <button
                onClick={() => openUserReport(
                  activeBlockState.peerId,
                  active.conversation_kind === "network" ? peerName(active.peer) : "the other support participant",
                )}
              >
                Report user
              </button>
            </>}
          </div>
          {activeBlockState?.blockedByMe && <p role="status">You blocked this user. Unblock them to resume one-to-one Messaging.</p>}
          {!activeBlockState?.blockedByMe && activeBlockState?.blockedByPeer
            && <p role="status">Messaging is unavailable for this conversation. Existing history remains visible.</p>}
          {reportTarget && <form onSubmit={submitUserReport} style={{ padding: 14, margin: "14px 0", border: "1px solid #CBD5E1", borderRadius: 12 }}>
            <fieldset disabled={reporting} style={{ border: 0, padding: 0, margin: 0 }}>
              <legend style={{ fontWeight: 800 }}>Report {reportTarget.label}</legend>
              <p style={{ margin: "6px 0 12px" }}>This creates a confidential Trust & Safety case for human review. It does not automatically block the user or decide an outcome.</p>
              <label htmlFor="report-user-reason">Reason</label>
              <select
                id="report-user-reason"
                value={reportReason}
                onChange={event => setReportReason(event.target.value)}
                required
              >
                <option value="">Select a reason</option>
                {REPORT_REASONS.map(reason => <option key={reason} value={reason}>{reason}</option>)}
              </select>
              <label htmlFor="report-user-detail" style={{ display: "block", marginTop: 10 }}>Additional detail (optional)</label>
              <textarea
                id="report-user-detail"
                value={reportDetail}
                onChange={event => setReportDetail(event.target.value)}
                maxLength={2000}
              />
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="submit" disabled={!reportReason || reporting}>{reporting ? "Submitting…" : "Submit report"}</button>
                <button type="button" onClick={closeUserReport}>Cancel</button>
              </div>
            </fieldset>
          </form>}
          <form onSubmit={send}>
            <label htmlFor="message-body" style={{ color: "#0F172A" }}>Message</label>
            <textarea
              id="message-body"
              value={body}
              onChange={event => setBody(event.target.value)}
              disabled={sending || messagingBlocked}
              maxLength={2000}
              required
            />
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <label>
                <span style={{ textDecoration: "underline", cursor: "pointer" }}>{uploading ? "Uploading…" : "Add private attachment"}</span>
                <input
                  type="file"
                  hidden
                  disabled={uploading || sending || removing || staged.length >= 5 || messagingBlocked}
                  accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.docx"
                  onChange={event => void uploadAttachment(event)}
                />
              </label>
              <small>PDF, image, text, or DOCX · 10 MB max · 5 files</small>
            </div>
            {staged.length > 0 && <ul aria-label="Staged attachments">{staged.map(item => <li key={item.id}>
              {item.original_name} · {bytesLabel(item.byte_size)}
              <button type="button" disabled={sending || uploading || removing} onClick={() => void removeAttachment(item.id)}>Remove</button>
              {unconfirmed.includes(item.id) && <button type="button" disabled={removing || uploading} onClick={() => {
                setStaged(current => current.filter(file => file.id !== item.id));
                setUnconfirmed(current => current.filter(id => id !== item.id));
                setError("");
                setStatus("File left out of this message. Storage removal is unconfirmed.");
              }}>Leave out of message</button>}
            </li>)}</ul>}
            <button disabled={sending || uploading || removing || messagingBlocked || unconfirmed.length > 0}>{sending ? "Sending…" : "Send message"}</button>
          </form>
          <div aria-label="Message history">{active.messages.map(message => <article
            key={message.id}
            style={{ padding: 12, borderBottom: "1px solid #E2E8F0", color: "#0F172A" }}
          >
            <p style={{ color: "#0F172A" }}>{message.body}</p>
            {message.attachments?.length ? <ul aria-label="Message attachments">{message.attachments.map(item => <li key={item.id}>
              <button onClick={() => void openAttachment(item.id, message.id)}>{item.original_name} · {bytesLabel(item.byte_size)}</button>
            </li>)}</ul> : null}
            <small style={{ color: "#0F172A" }}>{deliveryLabel(message)} · {new Date(message.created_at).toLocaleString()}</small>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button onClick={() => void act("REPORT", message.id)}>Report message</button>
              {active.conversation_kind === "group" && currentUserId && message.sender_id !== currentUserId && <button
                onClick={() => openUserReport(message.sender_id, "the sender of this message", message.id)}
              >
                Report user
              </button>}
            </div>
          </article>)}</div>
        </>}
      </article>
    </section>
  </PlaybookPage>;
}
