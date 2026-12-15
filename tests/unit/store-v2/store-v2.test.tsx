import { calculateRewardBalance } from "@/lib/reward-events";
import { describe, expect, it } from "vitest";
import { buildRedemption, canRedeem, connectNILPromotion, getStoreItems } from "@/lib/store-v2";
import StoreV2 from "@/components/store-v2/StoreV2";

describe("Store v2", () => {
  it("returns store items", () => {
    expect(getStoreItems().length).toBeGreaterThan(0);
  });

  it("checks redemption", () => {
    expect(canRedeem({ balance: 500, coinPrice: 300, inventory: 1 })).toBe(true);
  });

  it("uses coin balance alone for the redemption threshold", () => {
    for (const xp of [0, 1000]) {
      for (const coins of [4, 5]) {
        const balance = calculateRewardBalance([{ coins, xp }]);
        expect(canRedeem({ balance: balance.coins, coinPrice: 5, inventory: 1 })).toBe(coins === 5);
      }
    }
    expect(canRedeem({ balance: 5, coinPrice: 5, inventory: 0 })).toBe(false);
    expect(canRedeem({ balance: 0, coinPrice: 0, inventory: 1 })).toBe(true);
  });

  it.each([-1, 0.5, Number.NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])("rejects invalid values (%s)", value => {
    expect(canRedeem({ balance: 10, coinPrice: value, inventory: 1 })).toBe(false);
    expect(canRedeem({ balance: value, coinPrice: 1, inventory: 1 })).toBe(false);
    expect(canRedeem({ balance: 10, coinPrice: 1, inventory: value })).toBe(false);
    expect(() => buildRedemption({ scholarId: "s1", itemId: "i1", coinPrice: value })).toThrow(RangeError);
  });

  it("builds redemption", () => {
    expect(buildRedemption({ scholarId: "s1", itemId: "i1", coinPrice: 100 }).status).toBe("pending_fulfillment");
  });

  it("connects NIL promotion", () => {
    expect(connectNILPromotion({ athleteId: "a1", brandPartner: "Brand", storeItemId: "item" }).status).toContain("campaign");
  });

  it("component is defined", () => {
    expect(StoreV2).toBeTruthy();
  });
});
