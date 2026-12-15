import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PaymentTotals } from "@/app/admin/workshop-finance/PaymentTotals";
import { add, coins, dollars, experience, rewardLabel, subtract, usdCents } from "@/lib/amounts";
import { calculateRewardBalance } from "@/lib/reward-events";
import { summarizeAthleteFinances } from "@/lib/scholar-athlete/financialEngine";

it("rejects mixed arithmetic both at type check and at runtime",()=>{
  // @ts-expect-error Coins are never cents.
  expect(()=>add(coins(5), usdCents(10))).toThrow();
  // @ts-expect-error XP is not spendable.
  expect(()=>subtract(coins(12), experience(12))).toThrow();
  // @ts-expect-error Native arithmetic bypasses unit checks.
  expect(()=>dollars(1) + coins(100)).toThrow();
  expect(()=>coins(0.1)).toThrow();
  expect(()=>dollars(0.123)).toThrow();
  expect(()=>add(coins(Number.MAX_SAFE_INTEGER),coins(1))).toThrow();
  expect(()=>calculateRewardBalance([{coins:NaN,xp:2}])).toThrow();
});

it("keeps all three units independent and supports negative balances",()=>{
  const ledger=[{coins:8,xp:100},{coins:-3,xp:0}];
  const finance=()=>summarizeAthleteFinances([
    {id:"1",type:"income",amount:0.29,category:"work"},
    {id:"2",type:"expense",amount:0.30,category:"food"},
  ]);
  const original=finance();
  expect(original.availableAfterTrackedAllocations).toBe(-0.01);
  expect(original.currency).toBe("USD");
  expect(rewardLabel(coins(calculateRewardBalance(ledger).coins))).toBe("5 coins");
  ledger.push({coins:1,xp:200});
  expect(calculateRewardBalance(ledger)).toEqual({coins:6,xp:300});
  expect(finance()).toEqual(original);
  expect(rewardLabel(experience(300))).toBe("300 XP");
});

it("labels US dollars and distinguishes an unknown balance from zero",()=>{
  const html=renderToStaticMarkup(<PaymentTotals total={30050} paid={10000} scheduled={5000}/>);
  expect(html).toContain("US dollars");
  expect(html).toContain("$200.50");
  expect(html).toContain("$150.50");
  expect(html).not.toMatch(/XP|coin/i);
  expect(renderToStaticMarkup(<PaymentTotals total={1} paid={2} scheduled={0}/>)).not.toContain("$");
});
