// @vitest-environment node
import { expect, test, vi } from "vitest";
import { GET } from "@/app/api/community/events/route";

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ requireUser: session }));

function setup(rows: unknown[], error: { message: string } | null = null) {
  session.mockResolvedValue({ user: { id: "fixture" }, supabase: {
    rpc: async () => ({ data: rows, error })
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
      "capacity": 3,
      "going_count": 2
    },
    {
      "id": "1",
      "capacity": 2,
      "going_count": 2
    },
    {
      "id": "2",
      "capacity": 1,
      "going_count": 3
    },
    {
      "id": "3",
      "capacity": 0,
      "going_count": 0
    },
    {
      "id": "4",
      "capacity": null,
      "going_count": 2
    },
    {
      "id": "5",
      "capacity": -1,
      "going_count": 0
    },
    {
      "id": "6",
      "capacity": 4,
      "going_count": -1
    },
    {
      "id": "7",
      "capacity": 2,
      "going_count": null
    }
  ];
  const expected = [true,false,false,false,true,false,false,false];
  setup(rows);
  const response = await GET();
  expect(response.status).toBe(200);
  expect((await response.json()).events).toEqual(rows.map((row, i) => ({ ...row, hasAvailability: expected[i] })));
});

test("empty listings remain empty", async () => {
  setup([]);
  expect((await (await GET()).json()).events).toEqual([]);
});

test("failed reads do not return partial results", async () => {
  setup([], { message: "fixture failure" });
  const response = await GET();
  expect(response.status).toBe(400);
  expect(await response.json()).not.toHaveProperty("events");
});
