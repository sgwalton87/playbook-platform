"use client";

import { useEffect, useState, type FormEvent } from "react";
import { PlaybookCard } from "@/components/ui";
import {
  isFeedStoryGroup, isRecordStory, isRecordStoryOption, isRecordStoryPreview, recordStoryAudiences,
  type FeedStoryGroup, type RecordStory, type RecordStoryAudience, type RecordStoryOption, type RecordStoryPreview,
} from "@/lib/feed/recordStories";
import { recordPublicationFields } from "@/lib/record/publication";
import { supabase } from "@/lib/supabaseClient";

type Confirmable = RecordStoryPreview & { intent: string; groups: string[] };
type OwnedStoriesPage = { stories: RecordStory[]; nextCursor: string | null };

function isOwnedStoriesPage(value: unknown): value is OwnedStoriesPage {
  return !!value && typeof value === "object" && "stories" in value && Array.isArray(value.stories)
    && value.stories.every(story => isRecordStory(story) && story.owned)
    && "nextCursor" in value && (value.nextCursor === null || typeof value.nextCursor === "string");
}

export default function RecordAccomplishmentStories({ owner, suspended, listEpoch }: {
  owner: string; suspended: boolean; listEpoch: number;
}) {
  const [stories, setStories] = useState<RecordStory[]>([]);
  const [loadedEpoch, setLoadedEpoch] = useState<number | null>(null);
  const [options, setOptions] = useState<RecordStoryOption[] | null>(null);
  const [source, setSource] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [audience, setAudience] = useState<RecordStoryAudience>("only_me");
  const [preview, setPreview] = useState<Confirmable | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [groupList, setGroupList] = useState<{ epoch: number; groups: FeedStoryGroup[] } | null>(null);
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [ownedCursors, setOwnedCursors] = useState<(string | null)[]>([]);
  const [ownedPage, setOwnedPage] = useState<OwnedStoriesPage | null>(null);
  const managing = ownedCursors.length > 0;
  const beforeStory = ownedCursors.at(-1);

  useEffect(() => {
    if (suspended || managing) return;
    let current = true;
    async function refresh() {
      try {
        const { data, error } = await supabase.rpc("list_feed_record_stories");
        if (error || !Array.isArray(data) || !data.every(isRecordStory)) throw new Error("Story list unavailable");
        if (current) {
          setStories(data);
          setLoadedEpoch(listEpoch);
        }
      } catch {
        if (current) {
          setStories([]);
          setError("Record stories could not be refreshed.");
        }
      }
    }
    void refresh();
    return () => { current = false; };
  }, [suspended, revision, listEpoch, managing]);

  useEffect(() => {
    if (suspended || beforeStory === undefined) return;
    let current = true;
    async function refresh() {
      try {
        const { data, error } = await supabase.rpc("list_owned_feed_record_stories", {
          expected_owner: owner, before_story: beforeStory,
        });
        if (error || !isOwnedStoriesPage(data)) throw new Error("Owned stories unavailable");
        if (current) {
          setOwnedPage(data);
          setLoadedEpoch(listEpoch);
        }
      } catch {
        if (current) setError("Your Record stories could not be refreshed. Try opening them again.");
      }
    }
    void refresh();
    return () => { current = false; };
  }, [beforeStory, owner, suspended, revision, listEpoch]);

  function showOwnedPage(cursors: (string | null)[]) {
    setOwnedPage(null);
    setError("");
    setLoadedEpoch(null);
    setOwnedCursors(cursors);
  }

  useEffect(() => {
    if (suspended) return;
    let current = true;
    async function refresh() {
      try {
        const { data, error } = await supabase.rpc("list_my_feed_story_groups");
        if (error || !Array.isArray(data) || !data.every(isFeedStoryGroup)) throw new Error("Feed groups unavailable");
        if (current) setGroupList({ epoch: listEpoch, groups: data });
      } catch {
        if (current) setGroupList(null);
      }
    }
    void refresh();
    return () => { current = false; };
  }, [owner, suspended, revision, listEpoch]);

  const feedGroups = !suspended && groupList?.epoch === listEpoch ? groupList.groups : [];
  const publisherGroups = feedGroups.filter(group => group.joined && group.can_publish);
  const groupSelectionReady = audience !== "selected_groups" || (selectedGroups.length > 0
    && selectedGroups.every(id => publisherGroups.some(group => group.group_id === id)));

  const visibleStories = managing ? ownedPage?.stories ?? [] : stories;
  const listReady = !suspended && loadedEpoch === listEpoch;
  const ownSources = [...new Set((options ?? []).map(item => item.source_id))];

  function resetPreview() {
    setPreview(null);
    setConfirmed(false);
  }

  function cancel() {
    resetPreview();
    setOptions(null);
    setSelected([]);
    setSelectedGroups([]);
    setSource("");
    setAudience("only_me");
    setError("");
  }

  async function respondToGroup(group: FeedStoryGroup, accept: boolean) {
    setBusy(true);
    setError("");
    try {
      const { error } = await supabase.rpc("respond_to_feed_story_group", {
        target_membership: group.membership_id, accept_invitation: accept,
      });
      if (error) throw error;
      setGroupList(null);
      setSelectedGroups([]);
      resetPreview();
      setRevision(current => current + 1);
    } catch {
      setError("Feed group membership could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function choose() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data, error } = await supabase.rpc("get_feed_record_options", { expected_owner: owner });
      if (error || !Array.isArray(data) || !data.every(isRecordStoryOption)) throw new Error("Options unavailable");
      setOptions(data);
    } catch {
      setError("Approved Record fields could not be loaded.");
    } finally {
      setBusy(false);
    }
  }

  async function showPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    resetPreview();
    setError("");
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("preview_feed_record_story", {
        expected_owner: owner, requested_fields: selected, requested_audience: audience,
        requested_groups: audience === "selected_groups" ? selectedGroups : [],
      });
      if (error || !isRecordStoryPreview(data)) throw new Error("Preview unavailable");
      setPreview({ ...data, intent: crypto.randomUUID(), groups: audience === "selected_groups" ? selectedGroups : [] });
    } catch {
      setError("These fields or this audience are no longer eligible. Check your selection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    if (!preview || !confirmed) return;
    setBusy(true);
    setError("");
    try {
      const { error } = await supabase.rpc("publish_feed_record_story", {
        expected_owner: owner, intent: preview.intent, requested_fields: selected,
        requested_audience: preview.audience, confirmation: preview.confirmation, requested_groups: preview.groups,
      });
      if (error) throw error;
      cancel();
      setNotice("Record story saved.");
      setRevision(current => current + 1);
    } catch {
      setError("Sharing could not be confirmed. Retry this confirmation, or preview again if the source or audience changed.");
    } finally {
      setBusy(false);
    }
  }

  async function withdraw(story: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { error } = await supabase.rpc("withdraw_feed_record_story", {
        expected_owner: owner, story_id: story,
      });
      if (error) throw error;
      setStories(current => current.filter(item => item.id !== story));
      setOwnedPage(current => current && { ...current, stories: current.stories.filter(item => item.id !== story) });
      setRevision(current => current + 1);
      setNotice("Record story withdrawn.");
    } catch {
      setError("Withdrawal could not be confirmed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <PlaybookCard title="Record accomplishments">
    {feedGroups.length > 0 && <details>
      <summary>My Feed groups</summary>
      <ul>{feedGroups.map(group => <li key={group.membership_id}>
        {group.name}{" "}
        {!group.joined && <button type="button" disabled={busy || suspended}
          onClick={() => void respondToGroup(group, true)}>Join Feed group</button>}{" "}
        <button type="button" disabled={busy || suspended} onClick={() => void respondToGroup(group, false)}>
          {group.joined ? "Leave Feed group" : "Decline invitation"}
        </button>
      </li>)}</ul>
    </details>}
    {!options && <button type="button" disabled={busy || suspended} onClick={() => void choose()}>Share an accomplishment</button>}
    {options && <form onSubmit={showPreview}>
      <fieldset disabled={busy || suspended}>
        <legend>Choose reviewed Record fields</legend>
        {ownSources.length === 0 && <p>No Record fields are currently eligible to share.</p>}
        <p><label>Accomplishment <select value={source} onChange={event => {
          setSource(event.target.value);
          setSelected([]);
          resetPreview();
        }}>
          <option value="">Select an accomplishment</option>
          {ownSources.map((id, index) => {
            const fields = options.filter(option => option.source_id === id);
            const title = fields.find(option => typeof option.value === "string")?.value ?? "Approved service hours";
            return <option key={id} value={id}>{title} ({index + 1} of {ownSources.length})</option>;
          })}
        </select></label></p>
        {options.filter(option => option.source_id === source).map(({ field_id, field, value }) =>
          <label key={field_id} style={{ display: "block" }}>
            <input type="checkbox" checked={selected.includes(field_id)} onChange={event => {
              const checked = event.currentTarget.checked;
              setSelected(current => checked ? [...current, field_id] : current.filter(id => id !== field_id));
              resetPreview();
            }} /> {recordPublicationFields[field]} · {value}
          </label>
        )}
        <p><label>Record story audience <select value={audience} onChange={event => {
          setAudience(event.target.value as RecordStoryAudience);
          setSelectedGroups([]);
          resetPreview();
        }}>
          {Object.entries(recordStoryAudiences)
            .filter(([key]) => key !== "selected_groups" || publisherGroups.length > 0 || audience === key)
            .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label></p>
        {audience === "selected_groups" && <div role="group" aria-label="Choose Feed groups">
          {publisherGroups.length === 0 && <p>No Feed groups are currently available for you to publish to.</p>}
          {publisherGroups.map(group => <label key={group.group_id} style={{ display: "block" }}>
            <input type="checkbox" checked={selectedGroups.includes(group.group_id)}
              disabled={selectedGroups.length >= 10 && !selectedGroups.includes(group.group_id)}
              onChange={event => {
                const checked = event.currentTarget.checked;
                setSelectedGroups(current => checked ? [...current, group.group_id] : current.filter(id => id !== group.group_id));
                resetPreview();
              }} /> {group.name}
          </label>)}
        </div>}
        <button type="submit" disabled={!selected.length || !groupSelectionReady}>Preview Record story</button>{" "}
        <button type="button" onClick={cancel}>Cancel sharing</button>
      </fieldset>
    </form>}
    {preview && <section>
      <h3>Recipient preview</h3>
      <p>{recordStoryAudiences[preview.audience]}</p>
      {preview.audience === "friends" && <p>Current eligible accepted connections included in this confirmation can read the story.</p>}
      {preview.audience === "selected_groups" && <p>
        Eligible members of these Feed groups can read the story while their access remains active.{" "}
        {publisherGroups.filter(group => preview.groups.includes(group.group_id)).map(group => group.name).join(", ")}
      </p>}
      {preview.audience === "public" && <p>Anyone with the link can read the approved fields without signing in.</p>}
      <dl>{preview.fields.map(({ field, value }) => <div key={field}>
        <dt>{recordPublicationFields[field]}</dt><dd>{value}</dd>
      </div>)}</dl>
      <label><input type="checkbox" disabled={busy || suspended} checked={confirmed} onChange={event => setConfirmed(event.currentTarget.checked)} /> I agree to share these fields in Feed with this audience.</label>{" "}
      <button type="button" disabled={!confirmed || busy || suspended || !groupSelectionReady} onClick={() => void publish()}>Confirm Record story</button>
    </section>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    <button type="button" disabled={busy || suspended} onClick={() => showOwnedPage(managing ? [] : [null])}>
      {managing ? "Back to Record stories" : "Manage my Record stories"}
    </button>
    {managing && listReady && ownedPage?.stories.length === 0 && <p>No active Record stories on this page.</p>}
    {listReady && visibleStories.map(story => <article key={story.id}>
      <h3>{story.fields.length > 0
        ? <a href={`/feed/record-story/${story.id}`}>Open Record story</a>
        : "Record story unavailable to recipients"}</h3>
      {managing && <p>{recordStoryAudiences[story.audience]}</p>}
      <dl>{story.fields.map(({ field, value }) => <div key={field}>
        <dt>{recordPublicationFields[field]}</dt><dd>{value}</dd>
      </div>)}</dl>
      {story.owned && <button type="button" disabled={busy} onClick={() => void withdraw(story.id)}>Withdraw Record story</button>}
    </article>)}
    {managing && <nav aria-label="Your Record story pages">
      {ownedCursors.length > 1 && <button type="button" disabled={busy || suspended}
        onClick={() => showOwnedPage(ownedCursors.slice(0, -1))}>Newer stories</button>}
      {listReady && ownedPage?.nextCursor && <button type="button" disabled={busy}
        onClick={() => showOwnedPage([...ownedCursors, ownedPage.nextCursor])}>Older stories</button>}
    </nav>}
  </PlaybookCard>;
}
