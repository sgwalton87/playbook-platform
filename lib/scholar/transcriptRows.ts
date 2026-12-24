type Page<T> = {
  data: T[] | null;
  error: {code: string} | null;
  count: number | null;
};

// Both the screen and PDF must read the full owner-filtered result. A short
// page can reflect the server limit, so only the exact count ends the read.
export async function transcriptRows<T>(
  fetchPage: (first: number, last: number) => PromiseLike<Page<T>>,
) {
  const data: T[] = [];
  const ids = new Set<string>();
  let total: number | undefined;
  do {
    const page = await fetchPage(data.length, data.length + 99);
    // The PDF may check a missing legacy store only before any rows were read.
    if (page.error && !data.length) return {data: null, error: page.error};
    if (page.error || !Array.isArray(page.data) || page.count === null ||
        !Number.isSafeInteger(page.count) || page.count < 0 ||
        (total !== undefined && total !== page.count) ||
        data.length + page.data.length > page.count ||
        (!page.data.length && data.length < page.count)) {
      throw new Error("Incomplete transcript source");
    }
    total = page.count;
    for (const row of page.data) {
      if (!row || typeof row !== "object" || !("id" in row) ||
          typeof row.id !== "string" || !row.id || ids.has(row.id)) {
        throw new Error("Invalid transcript source ID");
      }
      ids.add(row.id);
      data.push(row);
    }
  } while (data.length < total);
  return {data, error: null};
}
