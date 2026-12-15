"use client";

import { useEffect, useState } from "react";
import { PlaybookCard, PlaybookGrid, PlaybookHero, PlaybookMetric, PlaybookMetrics, PlaybookPage, PlaybookPill } from "@/components/ui";
import { coins, experience, rewardLabel, subtract } from "@/lib/amounts";

type Item = {
  id: string; name: string; category: string; coin_price: number; inventory: number;
  requires_approval: boolean; hasAvailability: boolean;
};
type Redemption = { id: string; product_id: string; coins_spent: number; fulfillment_status: string; created_at: string };
type Store = { items: Item[]; redemptions: Redemption[]; balance: number; xp: number };

async function fetchStore(): Promise<Store> {
  const response = await fetch("/api/rewards/store", { cache: "no-store" });
  if (!response.ok) throw new Error("Store unavailable");
  const data: Store = await response.json();
  coins(data.balance);
  experience(data.xp);
  if (!Array.isArray(data.items) || !Array.isArray(data.redemptions)) throw new Error("Store unavailable");
  return data;
}

export default function StorePage() {
  const [store, setStore] = useState<Store | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [availabilityOnly, setAvailabilityOnly] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchStore().then(data => { if (active) setStore(data); })
      .catch(() => { if (active) setError("We couldn’t load your rewards. Refresh the page to try again."); });
    return () => { active = false; };
  }, []);

  async function redeem(item: Item) {
    if (busy || !item.hasAvailability) return;
    setBusy(item.id);
    setError("");
    setStatus("");
    try {
      const response = await fetch("/api/rewards/store", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ productId: item.id, requestId: crypto.randomUUID(), shippingPayload: {} }),
      });
      if (!response.ok) throw new Error();
      setStatus(item.name + " redeemed. Check your history for updates.");
    } catch {
      setError("We couldn’t confirm this redemption. Check your history before trying again.");
    }
    try {
      setStore(await fetchStore());
    } catch {
      setStore(null);
      setError("We couldn’t refresh your balance. Reload and check your history before redeeming again.");
    } finally {
      setBusy("");
    }
  }

  const shown = store?.items.filter(item => !availabilityOnly || item.hasAvailability) ?? [];
  return <PlaybookPage>
    <PlaybookHero eyebrow="Playbook Reward Store" title="Choose a reward"
      subtitle="Spend Playbook coins on rewards here. XP tracks your progress. Neither can be exchanged for cash." />
    {status && <p role="status" style={message}>{status}</p>}
    {error && <p role="alert" style={message}>{error}</p>}
    {!store && !error && <p role="status" style={message}>Loading your rewards…</p>}
    {store && <>
      <PlaybookMetrics>
        <PlaybookMetric label="Available rewards" value={rewardLabel(coins(store.balance))} />
        <PlaybookMetric label="Experience points" value={rewardLabel(experience(store.xp))} />
        <PlaybookMetric label="Products" value={String(store.items.length)} />
        <PlaybookMetric label="Recent redemptions" value={String(store.redemptions.length)} />
      </PlaybookMetrics>
      <section aria-label="Availability" style={message}>
        <label><input type="checkbox" checked={availabilityOnly} onChange={e => setAvailabilityOnly(e.target.checked)} />
          Only show rewards in stock that I can afford with my coins</label>
        <p role="status">{availabilityOnly && !shown.length ? "No matches. Clear the filter to see all rewards." :
          shown.length + " of " + store.items.length + " rewards shown"}</p>
      </section>
      <PlaybookGrid min={280}>{shown.map(item => {
        const valid = Number.isSafeInteger(item.coin_price) && item.coin_price >= 0 &&
          Number.isSafeInteger(item.inventory) && item.inventory >= 0;
        const available = valid && item.hasAvailability && item.inventory > 0 && item.coin_price <= store.balance;
        const label = !valid ? "Unavailable" : !item.inventory ? "Out of stock" : available ? "Redeem" :
          item.coin_price > store.balance ? "Need " + rewardLabel(subtract(coins(item.coin_price), coins(store.balance))) + " more" : "Unavailable";
        return <PlaybookCard key={item.id} eyebrow={item.category.replaceAll("_", " ")} title={item.name}>
          <p style={{fontSize:28,fontWeight:800}}>{valid ? rewardLabel(coins(item.coin_price)) : "Price unavailable"}</p>
          {valid && <PlaybookPill>{item.inventory} remaining</PlaybookPill>}
          {item.requires_approval && <PlaybookPill>Approval required</PlaybookPill>}
          <button disabled={!available || !!busy} onClick={() => void redeem(item)}
            style={{width:"100%",border:0,borderRadius:24,padding:13,fontWeight:800,marginTop:16,
              color:"#102944", background:available ? "#ffad60" : "#e2e8f0"}}>
            {busy === item.id ? "Redeeming…" : label}
          </button>
        </PlaybookCard>;
      })}</PlaybookGrid>
      <h2 style={message}>Redemption history</h2>
      {store.redemptions.length ? <PlaybookGrid min={280}>{store.redemptions.map(entry =>
        <PlaybookCard key={entry.id} eyebrow={entry.fulfillment_status}
          title={store.items.find(item => item.id === entry.product_id)?.name || "Reward"}>
          <PlaybookPill>{rewardLabel(coins(entry.coins_spent))}</PlaybookPill>
          <p>Redeemed {new Date(entry.created_at).toLocaleString()}</p>
        </PlaybookCard>)}</PlaybookGrid> :
        <PlaybookCard title="No redemptions yet"><p>Earn coins by completing lessons and reaching milestones.</p></PlaybookCard>}
    </>}
  </PlaybookPage>;
}

const message: React.CSSProperties = { maxWidth:1180, margin:"18px auto", padding:12, color:"#142440" };
