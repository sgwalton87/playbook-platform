// The invoker pager can include the signed-in owner's private and moderated rows.
// Check audience before fetching identities or interactions on either surface.
type Row = {
  user_id: string;
  visibility: string | null;
  moderation_state: string | null;
};
export function readableStories<T extends Row>(rows: T[], owner?: string) {
  return rows.filter((row): row is T & { visibility: "private" | "public" } =>
    row.moderation_state === "visible" &&
    (row.visibility === "public" ||
      (row.visibility === "private" && !!owner && row.user_id === owner)),
  );
}

// Keep the server cursor even when every story on the page is filtered out.
export function pageEnd(rows: {id: string; created_at: string}[]) {
  const last = rows.at(-1);
  return last ? { id: last.id, createdAt: last.created_at } : null;
}
