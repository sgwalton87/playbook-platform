export type AmountKey = 'licenseCents'|'implementationCents'|'servicesCents'|'discountCents'|'taxCents';
export const amountKeys: readonly AmountKey[];
export function dollarsToCents(raw:unknown):number|null;
export function centsToDollars(cents:unknown):string;
export function quoteDollarAmounts(fields:Record<AmountKey,unknown>):{amounts:Record<AmountKey,number>;subtotalCents:number;totalCents:number}|null;
export function formatQuoteMoney(cents:number):string;
