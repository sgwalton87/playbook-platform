import { expect, it } from "vitest";
import { transcriptRows } from "@/lib/scholar/transcriptRows";

it("reassembles a capped transcript without conflating identical titles", async () => {
  const rows = Array.from({length: 205}, (_, i) => ({id: String(i), title: "Service"}));
  const starts: number[] = [];
  const result = await transcriptRows(async (first, last) => {
    starts.push(first);
    expect(last).toBe(first + 99);
    return {data: rows.slice(first, first + 75), count: rows.length, error: null};
  });
  expect(starts).toEqual([0, 75, 150]);
  expect(result.data).toEqual(rows);
});

it.each([
  {name:"repeated row", count:2, data:[{id:"first"}]},
  {name:"missing id", count:2, data:[{id:""}]},
  {name:"short read", count:2, data:[]},
  {name:"count drift", count:3, data:[{id:"second"}]},
  {name:"missing total", count:null, data:[{id:"second"}]},
  {name:"excess rows", count:2, data:[{id:"second"},{id:"third"}]},
])("rejects $name before a transcript is built", async ({data, count}) => {
  await expect(transcriptRows(async first => first
    ? {data, count, error: null}
    : {data:[{id:"first"}], count:2, error:null})).rejects.toThrow(/source/);
});
