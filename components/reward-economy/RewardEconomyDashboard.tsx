"use client";

import Link from "next/link";

import {
  buildCoinLedgerEntry,
  buildRewardEvent,
  calculateRewardBalance,
  getRewardValue,
  type RewardEventType,
} from "@/lib/reward-events";
import {
  PlaybookCard,
  PlaybookGrid,
  PlaybookHero,
  PlaybookMetric,
  PlaybookMetrics,
  PlaybookPage,
  PlaybookPill,
} from "@/components/ui";

const demoEvents: RewardEventType[] = [
  "course.completed",
  "evidence.verified",
  "portfolio.shared",
  "recommendation.approved",
  "application.ready",
];

export default function RewardEconomyDashboard() {
  const ledger = demoEvents.map((eventType) =>
    buildCoinLedgerEntry({
      scholarId: "scholar-record",
      eventType,
    })
  );

  const balance = calculateRewardBalance(ledger);

  return (
    <PlaybookPage>
      <PlaybookHero eyebrow="Practice example" title="How rewards work"
        subtitle="These examples use fictional activity. Coins are for Playbook rewards. XP measures progress. Neither has cash value." />
      <p><Link href="/store">See my actual rewards</Link></p>

      <PlaybookMetrics>
        <PlaybookMetric label="Coins" value={String(balance.coins)} />
        <PlaybookMetric label="XP" value={String(balance.xp)} />
        <PlaybookMetric label="Reward Events" value={String(demoEvents.length)} />
      </PlaybookMetrics>

      <PlaybookGrid>
        {demoEvents.map((eventType) => {
          const value = getRewardValue(eventType);
          const event = buildRewardEvent({
            scholarId: "scholar-record",
            eventType,
          });

          return (
            <PlaybookCard key={eventType} eyebrow="Reward Event" title={eventType.replaceAll(".", " ")}>
              <p style={body}>{value.reason}</p>
              <p style={body}>+{value.coins} coins · +{value.xp} XP</p>
              <PlaybookPill>{event.processed ? "processed" : "ready"}</PlaybookPill>
            </PlaybookCard>
          );
        })}
      </PlaybookGrid>
    </PlaybookPage>
  );
}

const body: React.CSSProperties = {
  color: "#64748B",
  lineHeight: 1.6,
};
