"use client";

import Link from "next/link";

import { getCoinBalance, getDemoCoinLedger } from "@/lib/gamification";
import { PlaybookCard, PlaybookGrid, PlaybookHero, PlaybookMetric, PlaybookMetrics, PlaybookPage } from "@/components/ui";

export default function GamificationCenter() {
  const ledger = getDemoCoinLedger();
  const balance = getCoinBalance(ledger);

  return (
    <PlaybookPage>
      <PlaybookHero eyebrow="Practice example" title="How to earn coins"
        subtitle="These examples use fictional activity. Coins are for Playbook rewards. XP measures progress. Neither has cash value." />
      <p><Link href="/store">See my actual rewards</Link></p>
      <PlaybookMetrics>
        <PlaybookMetric label="Coin Balance" value={String(balance)} />
        <PlaybookMetric label="Reward Events" value={String(ledger.length)} />
      </PlaybookMetrics>
      <PlaybookGrid>
        {ledger.map((entry) => (
          <PlaybookCard key={`${entry.action}-${entry.createdAt}`} eyebrow="Coin Award" title={entry.action.replaceAll(".", " ")}>
            <p style={{ color: "#64748B" }}>+{entry.coins} coins</p>
          </PlaybookCard>
        ))}
      </PlaybookGrid>
    </PlaybookPage>
  );
}
