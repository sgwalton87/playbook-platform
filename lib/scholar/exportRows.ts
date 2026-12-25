type ExportPage = {data: unknown; count: number | null; error: unknown};

// The exact count applies after the ID filter but before the server page cap.
// Never emit a partial download or advance through a non-increasing cursor.
export async function exportRows(fetchPage: (cursor: string) => PromiseLike<ExportPage>) {
  const rows: Record<string, unknown>[] = [];
  let cursor = "";
  let remaining: number | undefined;
  do {
    const { data, error, count } = await fetchPage(cursor);
    if (error || !Array.isArray(data) || count == null || !Number.isSafeInteger(count) ||
        count < data.length || (remaining !== undefined && count !== remaining) ||
        (count > 0 && data.length === 0)) {
      throw new Error("Incomplete export source");
    }
    remaining = count - data.length;
    for (const row of data as unknown[]) {
      if (!row || typeof row !== "object" || !("id" in row) ||
          typeof row.id !== "string" || row.id <= cursor) {
        throw new Error("Invalid source cursor");
      }
      cursor = row.id;
      rows.push(row);
    }
  } while (remaining > 0);
  return rows;
}
