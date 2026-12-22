"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import CategoryEditor from "@/components/network/CategoryEditor";
import ProfileAvatar from "@/components/ProfileAvatar";
import { PlaybookCard, PlaybookGrid, PlaybookHero, PlaybookMetric, PlaybookMetrics, PlaybookPage, PlaybookPill } from "@/components/ui";
import { supabase } from "@/lib/supabaseClient";

type DirectoryPerson = { id: string; username: string | null; full_name: string | null; first_name: string | null; last_name: string | null; role: string | null; avatar_url: string | null; school: string | null; sport: string | null };
type SuggestedPerson = DirectoryPerson & { mutual_count: number | string };
type Person = DirectoryPerson & { name: string; connectionId: string | undefined; ownerId: string; connected: boolean; requested: boolean; incoming: boolean; outgoingRequestId: string | null; incomingRequestId: string | null; publicProfileLinkable: boolean; mutualCount: number; suggestedRank: number | null };
type Tab = "suggested" | "discover" | "connected" | "requests";

function personName(person: DirectoryPerson) { return person.full_name || [person.first_name, person.last_name].filter(Boolean).join(" ") || person.username || "Playbook member"; }
function roleLabel(role: string | null) { return String(role || "member").replaceAll("_", " ").replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function chunks<T>(items: T[], size: number) { const result: T[][] = []; for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size)); return result; }

export default function ConnectionsPage() {
  const router = useRouter();
  const [people, setPeople] = useState<Person[]>([]);
  const [tab, setTab] = useState<Tab>("suggested");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [categoryVersion, setCategoryVersion] = useState(0);
  const [categoryResult, setCategoryResult] = useState<{
    owner: string;
    people: Person[];
    labels: Map<string, string[]>;
    failed: boolean;
  } | null>(null);
  const [networkOwner, setNetworkOwner] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("Loading your governed network…");
  const [error, setError] = useState("");

  const loadNetwork = useCallback(async (discoverySearch = "") => {
    setError("");
    const { data: authData } = await supabase.auth.getUser();
    const user = authData.user;
    if (!user) { router.replace("/login?next=/connections"); return; }
    const normalizedSearch = discoverySearch.trim();
    const [connectionsResult, sentResult, incomingResult, directoryResult, suggestedResult] = await Promise.all([
      supabase.from("user_connections").select("id,connected_user_id").eq("user_id", user.id),
      supabase.from("connection_requests").select("id,recipient_id").eq("requester_id", user.id).eq("status", "pending"),
      supabase.from("connection_requests").select("id,requester_id").eq("recipient_id", user.id).eq("status", "pending"),
      supabase.rpc("get_public_network_directory", { search_text: normalizedSearch || null, result_limit: 100 }),
      supabase.rpc("get_network_suggested_users", { result_limit: 12 }),
    ]);
    const firstError = connectionsResult.error || sentResult.error || incomingResult.error || directoryResult.error || suggestedResult.error;
    if (firstError) throw new Error(firstError.message);
    const connections = new Map<string, string>((connectionsResult.data || []).map((row) => [row.connected_user_id, row.id]));
    const connectedIds = new Set(connections.keys());
    const sentRequests = new Map((sentResult.data || []).map((row) => [row.recipient_id, row.id]));
    const incomingRequests = new Map((incomingResult.data || []).map((row) => [row.requester_id, row.id]));
    const relationshipIds = [...new Set([...connectedIds, ...sentRequests.keys(), ...incomingRequests.keys()])];
    const relationshipChunks = chunks(relationshipIds, 100);
    const [relationshipIdentityResults, relationshipLinkabilityResults] = await Promise.all([
      Promise.all(relationshipChunks.map((requestedIds) => supabase.rpc("get_network_member_identities", { requested_ids: requestedIds }))),
      Promise.all(relationshipChunks.map((requestedIds) => supabase.rpc("get_network_public_profile_linkable_ids", { requested_ids: requestedIds }))),
    ]);
    const identityError = relationshipIdentityResults.find((result) => result.error)?.error;
    const linkabilityError = relationshipLinkabilityResults.find((result) => result.error)?.error;
    if (identityError || linkabilityError) throw new Error((identityError || linkabilityError)?.message || "Network identity could not be resolved.");

    const byId = new Map<string, DirectoryPerson>();
    const publicProfileIds = new Set<string>();
    const mutualCounts = new Map<string, number>();
    const suggestionRanks = new Map<string, number>();
    for (const person of (directoryResult.data || []) as DirectoryPerson[]) { byId.set(person.id, person); publicProfileIds.add(person.id); }
    ((suggestedResult.data || []) as SuggestedPerson[]).forEach((person, index) => {
      byId.set(person.id, person);
      publicProfileIds.add(person.id);
      mutualCounts.set(person.id, Number(person.mutual_count || 0));
      suggestionRanks.set(person.id, index + 1);
    });
    for (const result of relationshipIdentityResults) {
      for (const person of (result.data || []) as DirectoryPerson[]) byId.set(person.id, person);
    }
    for (const result of relationshipLinkabilityResults) {
      for (const row of (result.data || []) as Array<{ id: string }>) publicProfileIds.add(row.id);
    }

    const memberIds = [...byId.keys()];
    const mutualResults = await Promise.all(
      chunks(memberIds, 100).map((requestedIds) => supabase.rpc("get_network_mutual_connection_counts", { requested_ids: requestedIds }))
    );
    const mutualError = mutualResults.find((result) => result.error)?.error;
    if (mutualError) throw new Error(mutualError.message);
    for (const result of mutualResults) {
      for (const row of (result.data || []) as Array<{ member_id: string; mutual_count: number | string }>) mutualCounts.set(row.member_id, Number(row.mutual_count || 0));
    }

    const next = [...byId.values()].map((person): Person => ({
      ...person,
      name: personName(person),
      ownerId: user.id,
      connectionId: connections.get(person.id),
      connected: connectedIds.has(person.id),
      requested: sentRequests.has(person.id),
      incoming: incomingRequests.has(person.id),
      outgoingRequestId: sentRequests.get(person.id) || null,
      incomingRequestId: incomingRequests.get(person.id) || null,
      publicProfileLinkable: publicProfileIds.has(person.id),
      mutualCount: mutualCounts.get(person.id) || 0,
      suggestedRank: suggestionRanks.get(person.id) || null,
    }));
    setPeople(next);
    setMessage(next.length ? (normalizedSearch ? `Showing Network results for “${normalizedSearch}”.` : "Network state is current.") : (normalizedSearch ? `No Network members match “${normalizedSearch}”.` : "No discoverable members or connection requests yet."));
    setLoading(false);
  }, [router]);

  useEffect(() => {
    const discoverySearch = tab === "discover" ? search : "";
    const id = window.setTimeout(() => {
      setLoading(true);
      void loadNetwork(discoverySearch).catch((cause) => { setError(cause instanceof Error ? cause.message : "Network could not be loaded."); setLoading(false); });
    }, tab === "discover" && search.trim() ? 250 : 0);
    return () => window.clearTimeout(id);
  }, [loadNetwork, search, tab]);

  useEffect(() => {
    let lastOwner: string | null = null;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const owner = session?.user.id ?? null;
      if (lastOwner !== owner) {
        setCategory("");
        setCategoryResult(null);
      }
      lastOwner = owner;
      setNetworkOwner(owner);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (tab !== "connected" || !networkOwner) return;
    const controller = new AbortController();
    const owner = networkOwner;
    const connectionIds = people.flatMap(person =>
      person.ownerId === owner && person.connectionId ? [person.connectionId] : []);

    async function loadCategories() {
      const labels = new Map<string, string[]>();
      for (const batch of chunks(connectionIds, 12)) {
        if (controller.signal.aborted) return;
        const results = await Promise.all(batch.map(async id => ({
          id,
          result: await supabase.rpc("get_connection_categories", { connection_id: id }),
        })));
        for (const { id, result } of results) {
          if (result.error) {
            if ("code" in result.error && result.error.code === "42501") continue;
            throw result.error;
          }
          const response: unknown = result.data;
          const values = response && typeof response === "object" && "labels" in response ? response.labels : null;
          if (!Array.isArray(values) || !values.every(value => typeof value === "string")) {
            throw new Error("Invalid private category response");
          }
          labels.set(id, values);
        }
      }
      if (!controller.signal.aborted) {
        setCategoryResult({ owner, people, labels, failed: false });
      }
    }

    void loadCategories().catch(() => {
      if (!controller.signal.aborted) {
        setCategoryResult({ owner, people, labels: new Map(), failed: true });
      }
    });
    return () => controller.abort();
  }, [tab, networkOwner, people, categoryVersion]);

  async function mutate(action: "connect" | "cancel" | "accept" | "decline" | "disconnect", person: Person) {
    setBusy(person.id); setError("");
    try {
      if (action === "connect") {
        const result = await supabase.rpc("send_connection_request", { requested_recipient_id: person.id, requested_message: null });
        if (result.error) throw result.error;
      } else if (action === "cancel") {
        if (!person.outgoingRequestId) throw new Error("The outgoing request is no longer available. Refresh your Network and try again.");
        const result = await supabase.rpc("cancel_connection_request", { requested_request_id: person.outgoingRequestId });
        if (result.error) throw result.error;
      } else if (action === "accept" || action === "decline") {
        if (!person.incomingRequestId) throw new Error("The incoming request is no longer available. Refresh your Network and try again.");
        const result = await supabase.rpc("respond_to_connection_request", {
          requested_request_id: person.incomingRequestId,
          requested_decision: action === "accept" ? "accepted" : "declined",
        });
        if (result.error) throw result.error;
      } else {
        const result = await supabase.rpc("remove_connection", { requested_user_id: person.id });
        if (result.error) throw result.error;
      }
      await loadNetwork(tab === "discover" ? search : "");
      setMessage(action === "accept" ? "Connection accepted." : action === "connect" ? "Connection request sent." : action === "decline" ? "Connection request declined." : action === "cancel" ? "Connection request cancelled." : "Connection removed.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Network action failed."); }
    finally { setBusy(null); }
  }

  const suggested = people.filter((person) => person.suggestedRank !== null).sort((a, b) => (a.suggestedRank || 0) - (b.suggestedRank || 0));
  const discovered = people.filter((person) => !person.connected && !person.incoming);
  const connected = people.filter((person) => person.connected);
  const incoming = people.filter((person) => person.incoming);
  const source = tab === "suggested" ? suggested : tab === "discover" ? discovered : tab === "connected" ? connected : incoming;
  // Keep confirmed labels while the same owner's category edits are reloaded.
  // Identity changes and connection reloads still discard the old snapshot.
  const currentCategories = categoryResult?.people === people &&
    categoryResult.owner === networkOwner ? categoryResult : null;
  const options = new Map<string, string>();
  for (const labels of currentCategories?.labels.values() ?? []) {
    for (const label of labels) options.set(label.toLowerCase(), label);
  }
  const visible = useMemo(() => {
    if (tab === "discover") return source;
    const candidates = tab === "connected" && category
      ? source.filter(person => person.connectionId && currentCategories?.labels.get(person.connectionId)
          ?.some(label => label.toLowerCase() === category))
      : source;
    const query = search.trim().toLowerCase();
    if (!query) return candidates;
    return candidates.filter((person) => [person.name, person.username, person.role, person.school, person.sport].some((value) => String(value || "").toLowerCase().includes(query)));
  }, [search, source, tab, category, currentCategories]);

  return <PlaybookPage>
    <PlaybookHero eyebrow="Playbook Network" title="Build the people around your next move" subtitle="Discover public Playbook members, see explainable connection suggestions, manage requests, and keep relationship identity separate from private Scholar data." />
    <PlaybookMetrics><PlaybookMetric label="Suggested" value={String(suggested.length)} /><PlaybookMetric label="Connected" value={String(connected.length)} /><PlaybookMetric label="Incoming" value={String(incoming.length)} /><PlaybookMetric label="Discovery results" value={String(discovered.length)} /></PlaybookMetrics>
    <div role="status" aria-live="polite" style={status}>{loading ? "Loading…" : message}</div>
    {error && <div role="alert" style={alert}>{error} <button onClick={() => void loadNetwork(tab === "discover" ? search : "")}>Retry</button></div>}
    <section style={toolbar} aria-label="Network controls"><div style={tabs}>{(["suggested", "discover", "connected", "requests"] as Tab[]).map((value) => <button key={value} type="button" onClick={() => setTab(value)} aria-pressed={tab === value} style={tab === value ? activeTab : tabButton}>{value === "suggested" ? "Suggested" : value === "discover" ? "Discover" : value === "connected" ? "Connected" : "Requests"}</button>)}</div><input aria-label="Search network" placeholder="Search name, role, school, or sport" value={search} onChange={(event) => setSearch(event.target.value)} style={searchInput} /></section>
    {tab === "connected" && <section style={toolbar} aria-label="Private category filters">
      <label>
        Private category
        <select value={category} onChange={event => setCategory(event.target.value)} style={searchInput}>
          <option value="">All categories</option>
          {category && !options.has(category) && <option value={category}>{category}</option>}
          {[...options.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([key, label]) =>
            <option key={key} value={key}>{label}</option>
          )}
        </select>
      </label>
      {currentCategories?.failed && <p role="alert">Private categories could not load. <button type="button" onClick={() => setCategoryVersion(value => value + 1)}>Retry categories</button></p>}
    </section>}
    {!loading && visible.length === 0 ? <PlaybookCard eyebrow="Network" title={tab === "suggested" ? "No suggestions yet" : "Nothing in this view yet"}><p style={copy}>{tab === "suggested" ? "Suggestions appear only when you share at least one connection with a public, consented member who is not already connected to you and has no pending request with you. Use Discover to find other Playbook members." : "Public discovery respects profile visibility and active publication consent. Existing and pending connection partners remain resolvable through a separate relationship-aware identity boundary."}</p></PlaybookCard> : <PlaybookGrid min={280}>{visible.map((person) => <PlaybookCard key={person.id} eyebrow={roleLabel(person.role)} title={person.name}><div style={identityRow}><ProfileAvatar src={person.avatar_url} name={person.name} size={54} /><div><p style={copy}>{person.school || "Playbook Network"}{person.sport ? ` · ${person.sport}` : ""}</p>{person.username && (person.publicProfileLinkable ? <Link href={`/u/${person.username}`} style={profileLink}>@{person.username}</Link> : <span style={privateIdentity}>@{person.username} · Private profile</span>)}<p style={mutualCopy}>{person.mutualCount === 1 ? "1 mutual connection" : `${person.mutualCount} mutual connections`}</p></div></div><div style={actions}>{person.suggestedRank !== null && !person.connected && !person.incoming && !person.requested && <PlaybookPill>Suggested because of mutual connections</PlaybookPill>}{person.connected ? <><PlaybookPill>Connected</PlaybookPill><Link href={`/messages?peer=${encodeURIComponent(person.id)}`} style={messageLink}>Message</Link><button disabled={busy === person.id} onClick={() => void mutate("disconnect", person)} style={secondaryButton}>Disconnect</button></> : person.incoming ? <><button disabled={busy === person.id} onClick={() => void mutate("accept", person)} style={primaryButton}>Accept</button><button disabled={busy === person.id} onClick={() => void mutate("decline", person)} style={secondaryButton}>Decline</button></> : person.requested ? <><PlaybookPill>Requested</PlaybookPill><button disabled={busy === person.id} onClick={() => void mutate("cancel", person)} style={secondaryButton}>Cancel request</button></> : <button disabled={busy === person.id} onClick={() => void mutate("connect", person)} style={primaryButton}>Connect</button>}</div>
      {tab === "connected" && person.connectionId && (
        <CategoryEditor key={person.connectionId} connectionId={person.connectionId} ownerId={person.ownerId} name={person.name} onSave={() => setCategoryVersion(value => value + 1)} />
      )}
    </PlaybookCard>)}</PlaybookGrid>}
  </PlaybookPage>;
}

const status: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 12px", color: "#334155" };
const alert: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 14px", padding: 12, borderRadius: 12, border: "1px solid #FCA5A5", background: "#FEF2F2", color: "#991B1B" };
const toolbar: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 20px", display: "flex", justifyContent: "space-between", gap: 14, alignItems: "center", flexWrap: "wrap" };
const tabs: React.CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap" };
const tabButton: React.CSSProperties = { border: "1px solid #CBD5E1", background: "#FFFFFF", color: "#0F172A", borderRadius: 999, padding: "10px 14px", fontWeight: 850, cursor: "pointer" };
const activeTab: React.CSSProperties = { ...tabButton, background: "#0F172A", color: "#FFFFFF", borderColor: "#0F172A" };
const searchInput: React.CSSProperties = { flex: "1 1 300px", maxWidth: 460, border: "1px solid #CBD5E1", borderRadius: 14, padding: "12px 14px", background: "#FFFFFF", color: "#0F172A" };
const identityRow: React.CSSProperties = { display: "flex", gap: 12, alignItems: "center", marginBottom: 16 };
const copy: React.CSSProperties = { color: "#64748B", lineHeight: 1.55, margin: 0 };
const profileLink: React.CSSProperties = { display: "inline-block", marginTop: 5, color: "#EA580C", fontWeight: 850, textDecoration: "none" };
const privateIdentity: React.CSSProperties = { display: "inline-block", marginTop: 5, color: "#64748B", fontWeight: 750 };
const mutualCopy: React.CSSProperties = { color: "#64748B", fontSize: 13, fontWeight: 700, margin: "5px 0 0" };
const actions: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 12 };
const baseButton: React.CSSProperties = { borderRadius: 999, padding: "10px 14px", fontWeight: 900, cursor: "pointer" };
const primaryButton: React.CSSProperties = { ...baseButton, border: 0, background: "#F97316", color: "#FFFFFF" };
const secondaryButton: React.CSSProperties = { ...baseButton, border: "1px solid #CBD5E1", background: "#FFFFFF", color: "#0F172A" };
const messageLink: React.CSSProperties = { ...baseButton, background: "#0F172A", color: "#FFFFFF", textDecoration: "none" };
