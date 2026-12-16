import {add, dollars, subtract, usdCents} from "@/lib/amounts";

export type FinancialEntry = {
  id: string;
  type: "income" | "expense" | "saving" | "tax_reserve";
  amount: number;
  currency?: "USD";
  category: string;
};

export function summarizeAthleteFinances(
  entries: FinancialEntry[]
) {
  const totals = { income: usdCents(0), expense: usdCents(0), saving: usdCents(0), tax_reserve: usdCents(0) };
  for (const entry of entries) {
    if ((entry.currency !== undefined && entry.currency !== "USD") || !Object.hasOwn(totals, entry.type)) {
      throw new TypeError("Expected an athlete finance entry in US dollars.");
    }
    totals[entry.type] = add(totals[entry.type], dollars(entry.amount));
  }
  const available = subtract(subtract(subtract(totals.income, totals.expense), totals.saving), totals.tax_reserve);
  return {
    currency: "USD" as const,
    income: totals.income.value / 100,
    expenses: totals.expense.value / 100,
    saving: totals.saving.value / 100,
    taxReserve: totals.tax_reserve.value / 100,
    availableAfterTrackedAllocations: available.value / 100,
  };
}

export function getAthleteFinancialLearningPath(input: {
  hasIncome: boolean;
  hasContract: boolean;
  hasBudget: boolean;
  hasTaxReservePlan: boolean;
}) {
  const lessons: string[] = [];

  if (!input.hasBudget) lessons.push("Build Your NIL Budget");
  if (input.hasIncome) lessons.push("Understanding Earned Income");
  if (input.hasContract) lessons.push("Reading Compensation Terms");
  if (!input.hasTaxReservePlan) {
    lessons.push("Tax Planning Fundamentals");
  }

  lessons.push("Saving and Investing for Long-Term Goals");

  return lessons;
}
