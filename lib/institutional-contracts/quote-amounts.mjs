// UI-only conversion. All persisted and server-side financial values remain cents.
export const amountKeys = ['licenseCents','implementationCents','servicesCents','discountCents','taxCents'];
const MAX_CENTS = 10_000_000_000;
export function dollarsToCents(raw) {
 if (typeof raw !== 'string' || !/^(?:0|[1-9][0-9]{0,8})(?:\.[0-9]{1,2})?$/.test(raw)) return null;
 const [whole, fraction = ''] = raw.split('.');
 const cents = Number(whole + fraction.padEnd(2, '0'));
 return Number.isSafeInteger(cents) && cents <= MAX_CENTS ? cents : null;
}
export function centsToDollars(cents) {
 if (!Number.isSafeInteger(cents) || cents < 0 || cents > MAX_CENTS) return '';
 return String(Math.floor(cents / 100)) + '.' + String(cents % 100).padStart(2, '0');
}
export function quoteDollarAmounts(fields) {
 const amounts = {};
 for (const key of amountKeys) {
  const cents = dollarsToCents(fields[key]);
  if (cents === null) return null;
  amounts[key] = cents;
 }
 const subtotalCents = amounts.licenseCents + amounts.implementationCents + amounts.servicesCents;
 const totalCents = subtotalCents - amounts.discountCents + amounts.taxCents;
 if (amounts.discountCents > subtotalCents || totalCents <= 0 || totalCents > MAX_CENTS) return null;
 return {amounts, subtotalCents, totalCents};
}
export function formatQuoteMoney(cents) {
 if (!Number.isSafeInteger(cents) || cents < 0) return 'Unavailable';
 return new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
}
