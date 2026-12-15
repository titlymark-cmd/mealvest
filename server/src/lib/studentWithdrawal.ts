export const STUDENT_WITHDRAWAL_FEE_PERCENT = 5;

export function computeStudentWithdrawalSplit(grossCents: number, feePercent: number = STUDENT_WITHDRAWAL_FEE_PERCENT): {
  grossCents: number;
  feeCents: number;
  netCents: number;
} {
  if (!Number.isSafeInteger(grossCents) || grossCents <= 0) {
    throw new Error("Gross withdrawal must be a positive integer number of cents.");
  }
  if (!Number.isFinite(feePercent) || feePercent < 0 || feePercent > 100) {
    throw new Error("Withdrawal fee must be between 0 and 100 percent.");
  }
  const feeCents = Math.round((grossCents * feePercent) / 100);
  return {
    grossCents,
    feeCents,
    netCents: grossCents - feeCents,
  };
}
