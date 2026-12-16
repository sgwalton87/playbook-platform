import { subtract, usdCents } from "@/lib/amounts";
import { usd } from "@/lib/workshop-finance/pricing.mjs";

export function PaymentTotals({total, paid, scheduled}: {total:number; paid:number; scheduled:number}) {
  if (![total, paid, scheduled].every(value => Number.isSafeInteger(value) && value >= 0) ||
      paid > total || scheduled > total - paid) {
    return <p role="alert">Check this invoice in BILL before using its balance.</p>;
  }
  const balance = subtract(usdCents(total), usdCents(paid));
  const due = subtract(balance, usdCents(scheduled));
  return <section aria-label="Invoice totals in US dollars">
    <strong>Invoice amounts in US dollars (USD)</strong>
    <p>Applied {usd(paid)} · Balance {usd(balance.value)}</p>
    {scheduled > 0 && <p>Pending clearance {usd(scheduled)} · BILL amount due {usd(due.value)}. The balance includes pending funds.</p>}
  </section>;
}
