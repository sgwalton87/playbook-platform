import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import StoreV2 from "@/components/store-v2/StoreV2";
import { getCoinBalance } from "@/lib/gamification";
import { getCoinBalance as ledgerCoins, getDemoCoinLedger } from "@/lib/gamification/gamificationEngine";
import { getStoreItems } from "@/lib/store-v2";

// Replace the store's default input, keeping the real ledger calculation and eligibility rule.
vi.mock("@/lib/gamification", () => ({ getCoinBalance: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it.each([false, true])("shows the coin threshold in the example store (with XP: %s)", withXP => {
  const item = getStoreItems().find(entry => entry.inventory > 0 && entry.coinPrice > 0);
  if (!item) throw new Error("Expected an in-stock example with a positive coin price");

  const [entry] = getDemoCoinLedger();
  const xp = withXP ? item.coinPrice : 0;
  const view = render(<></>);
  for (const coins of [item.coinPrice - 1, item.coinPrice, item.coinPrice - 1]) {
    vi.mocked(getCoinBalance).mockReturnValue(ledgerCoins([{ ...entry, coins, xp }]));
    view.rerender(<StoreV2 />);

    const heading = screen.getByRole("heading", { name: item.name });
    const card = heading.closest("article");
    if (!card) throw new Error("Missing reward card");
    const reward = within(card);
    const eligible = coins === item.coinPrice;
    expect(reward.getByText(`${item.coinPrice} coins`)).toBeTruthy();
    expect(reward.getByText(eligible ? "redeemable" : "earn more coins")).toBeTruthy();
    expect(reward.queryByText(eligible ? "earn more coins" : "redeemable")).toBeNull();
    const metric = screen.getByText("Coin Balance").closest("article");
    expect(metric?.querySelector("strong")?.textContent).toBe(String(coins));
  }

  expect(screen.getByText(/These examples use fictional activity/)).toBeTruthy();
  expect(screen.getByText(/Neither has cash value/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "See my actual rewards" }).getAttribute("href")).toBe("/store");
});
