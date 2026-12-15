// Numeric fields are decoded at their source. No exchange rate exists between units.
type Unit = "USD" | "coins" | "XP";
export type Amount<U extends Unit> = Readonly<{ unit: U; value: number }>;

function amount<U extends Unit>(unit: U, value: number): Amount<U> {
  if (!Number.isSafeInteger(value)) throw new RangeError("A whole, safe number of units is required.");
  return Object.freeze({
    unit, value,
    [Symbol.toPrimitive]() { throw new TypeError("Use explicit arithmetic with matching units."); },
  });
}

export const usdCents = (value: number) => amount("USD", value);
export const coins = (value: number) => amount("coins", value);
export const experience = (value: number) => amount("XP", value);

export function dollars(value: number) {
  // Athlete entries arrive in dollars. Parse decimal digits so 0.29 never becomes 28 cents.
  const match = typeof value === "number" && /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!match) throw new RangeError("Enter a nonnegative dollar amount to the nearest cent.");
  return usdCents(Number(match[1] + (match[2] ?? "").padEnd(2, "0")));
}

function check<U extends Unit>(left: Amount<U>, right: Amount<NoInfer<U>>) {
  if (left.unit !== right.unit || !["USD", "coins", "XP"].includes(left.unit) ||
      !Number.isSafeInteger(left.value) || !Number.isSafeInteger(right.value)) {
    throw new TypeError("Amounts must have matching units.");
  }
}
export function add<U extends Unit>(left: Amount<U>, right: Amount<NoInfer<U>>) {
  check(left, right);
  return amount(left.unit, left.value + right.value);
}
export function subtract<U extends Unit>(left: Amount<U>, right: Amount<NoInfer<U>>) {
  check(left, right);
  return amount(left.unit, left.value - right.value);
}

export function rewardLabel(total: Amount<"coins" | "XP">): string {
  if (total.unit !== "coins" && total.unit !== "XP") throw new TypeError("Expected a reward balance.");
  return total.value.toLocaleString("en-US") + " " + (total.unit === "coins" && total.value === 1 ? "coin" : total.unit);
}
