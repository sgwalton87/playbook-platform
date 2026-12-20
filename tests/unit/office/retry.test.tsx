import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Office from "@/app/admin/Office";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabaseClient", () => ({ supabase: { rpc } }));
afterEach(() => { cleanup(); rpc.mockReset(); });

it("reuses a pending case ID until confirmation and rotates it for a new submission", async () => {
  const submitted: string[] = [];
  rpc.mockImplementation(async (_name: string, input: { command?: { requestId: string } }) => {
    if (!input.command) return { data: { metrics: {}, rows: [] } };
    submitted.push(input.command.requestId);
    if (submitted.length === 1) throw new Error("Acknowledgement lost");
    if (submitted.length === 2) return { data: {} };
    return { data: { saved: true } };
  });
  render(<Office area="support" finance={false} />);
  fireEvent.click(screen.getByText("Open a case"));
  const subject = screen.getByLabelText("Issue and reference") as HTMLInputElement;
  const create = screen.getByRole("button", { name: "Create case" }) as HTMLButtonElement;
  async function send(value: string, count: number) {
    fireEvent.change(subject, { target: { value } });
    fireEvent.click(create);
    await waitFor(() => {
      expect(submitted).toHaveLength(count);
      expect(create.disabled).toBe(false);
    });
  }
  await send("Example A", 1);
  expect(screen.getByText(/Case creation unconfirmed/)).toBeTruthy();
  await send("Example A", 2);
  expect(subject.value).toBe("Example A");
  await send("Example A", 3);
  expect(subject.value).toBe("");
  await send("Example A", 4);
  expect(submitted[0]).toMatch(/^[0-9a-f-]{36}$/i);
  expect(new Set(submitted.slice(0, 3)).size).toBe(1);
  expect(submitted[3]).not.toBe(submitted[0]);
});
