export type PayoutAmountProvider = "paystack" | "cyzora";

export interface PayoutAmounts {
  amountKes: string;
  carryInKes: string;
  carryOutKes: string;
}

function kesToCents(value: string): number {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) throw new Error(`Invalid KES amount: ${value}`);
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) throw new Error("KES amount exceeds the safe payout calculation range.");
  return cents;
}

function centsToKes(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

export function calculatePayoutAmounts(
  orderEntitlementKes: string,
  carryInKes: string,
  provider: PayoutAmountProvider
): PayoutAmounts {
  const carryInCents = kesToCents(carryInKes);
  const totalCents = kesToCents(orderEntitlementKes) + carryInCents;
  if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
    throw new Error("Payout entitlement must be a positive safe KES amount.");
  }

  const amountCents = provider === "cyzora" ? Math.floor(totalCents / 100) * 100 : totalCents;
  return {
    amountKes: centsToKes(amountCents),
    carryInKes: centsToKes(carryInCents),
    carryOutKes: centsToKes(totalCents - amountCents),
  };
}
