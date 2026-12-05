export const STUDENT_WITHDRAWAL_FEE_PERCENT = 5;

export function computeStudentWithdrawalSplit(grossCents: number): {
  grossCents: number;
  feeCents: number;
  netCents: number;
} {
  if (!Number.isSafeInteger(grossCents) || grossCents <= 0) {
    throw new Error("Gross withdrawal must be a positive integer number of cents.");
  }
  const feeCents = Math.round((grossCents * STUDENT_WITHDRAWAL_FEE_PERCENT) / 100);
  return {
    grossCents,
    feeCents,
    netCents: grossCents - feeCents,
  };
}
