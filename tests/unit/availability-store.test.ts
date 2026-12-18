// @vitest-environment node
import { expect, test, vi } from "vitest";
import { GET } from "@/app/api/rewards/store/route";

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ requireUser: session }));

function setup(rows: unknown[], error: { message: string } | null = null) {
  session.mockResolvedValue({ user: { id: "fixture" }, supabase: {
    from(table: string) {
      const data = table === "store_products" ? rows : table === "coin_ledger" ? [{ coins: 5, xp: 0 }] : [];
      return { data, error, select() { return this; }, eq() { return this; }, order() { return this; }, limit() { return this; } };
    }
  } });
}

test("signed-out requests do not get availability data", async () => {
  session.mockResolvedValue({ user: null });
  expect((await GET()).status).toBe(401);
});

test("preserves all returned records and marks availability at boundaries", async () => {
  const rows = [
    {
      "id": "0",
      "inventory": 1,
      "coin_price": 5
    },
    {
      "id": "1",
      "inventory": 1,
      "coin_price": 6
    },
    {
      "id": "2",
      "inventory": 0,
      "coin_price": 1
    },
    {
      "id": "3",
      "inventory": 3,
      "coin_price": 1
    },
    {
      "id": "4",
      "inventory": -1,
      "coin_price": 1
    },
    {
      "id": "5",
      "inventory": 1,
      "coin_price": -1
    },
    {
      "id": "6",
      "inventory": null,
      "coin_price": 1
    }
  ];
  const expected = [true,false,false,true,false,false,false];
  setup(rows);
  const response = await GET();
  expect(response.status).toBe(200);
  expect((await response.json()).items).toEqual(rows.map((row, i) => ({ ...row, hasAvailability: expected[i] })));
});

test("empty listings remain empty", async () => {
  setup([]);
  expect((await (await GET()).json()).items).toEqual([]);
});

test("failed reads do not return partial results", async () => {
  setup([], { message: "fixture failure" });
  const response = await GET();
  expect(response.status).toBe(400);
  expect(await response.json()).not.toHaveProperty("items");
});
