import crypto from "crypto";
import { env } from "../config/env";
import { pool } from "../config/db";
import { ApiError } from "../middleware/errorHandler";
import { centsToStr, toCents } from "../lib/money";
import { normalizeKenyanPhone } from "../lib/phone";
import * as cyzoraPayouts from "./cyzoraPayoutService";
import * as transferService from "./paystackTransferService";
import { classifyProviderSendError } from "./payoutOutcome";

export type StudentPayoutProvider = "paystack" | "cyzora";

export function activeStudentPayoutProvider(): StudentPayoutProvider {
  return env.paymentProviderDefault === "cyzora" ? "cyzora" : "paystack";
}

export function generateStudentPayoutReference(withdrawalId: string, attemptNumber: number): string {
  return `SW-${withdrawalId.slice(0, 8).toUpperCase()}-${attemptNumber}-${crypto.randomBytes(4).toString("hex")}`;
}

async function withClient<T>(fn: (client: import("pg").PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const value = await fn(client);
    await client.query("COMMIT");
    return value;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function submitWithdrawal(withdrawalId: string, adminId: string | null = null): Promise<any> {
  const provider = activeStudentPayoutProvider();
  const claimed = await withClient(async (client) => {
    const found = await client.query("SELECT * FROM savings_withdrawals WHERE id = $1 FOR UPDATE", [withdrawalId]);
    const w = found.rows[0];
    if (!w) throw new ApiError(404, "WITHDRAWAL_NOT_FOUND", "No matching withdrawal found.");
    if (w.status === "completed" || w.status === "rejected") {
      throw new ApiError(409, "WITHDRAWAL_FINAL", `This withdrawal is already ${w.status}.`);
    }
    if (adminId === null && w.status !== "pending") {
      throw new ApiError(409, "WITHDRAWAL_IN_PROGRESS", "This withdrawal is already in progress.");
    }
    if (adminId !== null && w.status !== "failed") {
      throw new ApiError(409, "INVALID_TRANSITION", `This withdrawal is ${w.status}; only failed withdrawals can be retried.`);
    }
    if (w.payout_method === "bank") {
      const attemptNumber = Number(w.submission_attempts || 0) + 1;
      const reference = generateStudentPayoutReference(withdrawalId, attemptNumber);
      await client.query(
        `INSERT INTO savings_withdrawal_attempts
           (withdrawal_id, attempt_number, reference, provider, status, failure_code, failure_reason, initiated_by_admin_id)
         VALUES ($1,$2,$3,$4,'failed','PAYOUT_METHOD_UNSUPPORTED','Automated bank payouts are not configured.', $5)`,
        [withdrawalId, attemptNumber, reference, provider, adminId]
      );
      const result = await client.query(
        `UPDATE savings_withdrawals SET status='failed', payout_reference=$2, provider=$3,
          failure_code='PAYOUT_METHOD_UNSUPPORTED',
          failure_reason='Automated bank payouts are not configured.', submission_attempts=$4,
          last_attempt_at=now(), updated_at=now() WHERE id=$1 RETURNING *`,
        [withdrawalId, reference, provider, attemptNumber]
      );
      return result.rows[0];
    }

    const attemptNumber = Number(w.submission_attempts || 0) + 1;
    const reference = generateStudentPayoutReference(withdrawalId, attemptNumber);
    await client.query(
      `INSERT INTO savings_withdrawal_attempts
         (withdrawal_id, attempt_number, reference, provider, status, initiated_by_admin_id)
       VALUES ($1,$2,$3,$4,'processing',$5)`,
      [withdrawalId, attemptNumber, reference, provider, adminId]
    );
    await client.query(
      `UPDATE savings_withdrawals SET payout_reference=$2, provider=$3, status='processing',
        failure_code=NULL, failure_reason=NULL, submission_attempts=$4,
        submitted_at=COALESCE(submitted_at,now()), last_attempt_at=now(), updated_at=now()
       WHERE id=$1`,
      [withdrawalId, reference, provider, attemptNumber]
    );
    return { ...w, payout_reference: reference, provider, submission_attempts: attemptNumber };
  });

  const netCents = toCents(claimed.student_amount);
  const reference = claimed.payout_reference;
  const attemptNumber = Number(claimed.submission_attempts);

  try {
    if (provider === "cyzora") {
      const phone = normalizeKenyanPhone(claimed.payout_destination);
      if (!phone) throw new ApiError(400, "PAYOUT_DETAILS_INVALID", "The payout phone number is invalid.");
      const initiated = await cyzoraPayouts.createPayout({
        amount: netCents / 100,
        reference,
        destination: { destination_type: "mobile", phone },
        description: `MEALVEST student withdrawal ${withdrawalId}`,
        allowFractionalCents: true,
      });
      const mapped = cyzoraPayouts.mapCyzoraPayoutStatus(initiated.status);
      if (mapped === "failed") {
        return await applyStudentFailure(withdrawalId, attemptNumber, reference,
          initiated.payoutId, initiated.failureReason, "CYZORA_PAYOUT_FAILED");
      }
      if (mapped === "successful") {
        if (initiated.amountKes == null || Math.round(initiated.amountKes * 100) !== netCents) {
          if (initiated.amountKes == null) {
            return await applyStudentProcessing(withdrawalId, attemptNumber, reference,
              initiated.payoutId, initiated.feeKes, null);
          }
          return await applyStudentFailure(withdrawalId, attemptNumber, reference,
            initiated.payoutId, "Cyzora reported a different payout amount.", "PAYOUT_AMOUNT_MISMATCH");
        }
        return await applyStudentSuccess(withdrawalId, attemptNumber, reference, initiated.payoutId,
          initiated.feeKes, netCents / 100);
      }
      return await applyStudentProcessing(withdrawalId, attemptNumber, reference,
        initiated.payoutId, initiated.feeKes, initiated.amountKes);
    }

    const phone = normalizeKenyanPhone(claimed.payout_destination);
    if (!phone) throw new ApiError(400, "PAYOUT_DETAILS_INVALID", "The payout phone number is invalid.");
    const recipient = await transferService.createRecipient({
      method: "send_money",
      phoneNumber: phone,
      accountHolderName: "MEALVEST student",
    });
    const initiated = await transferService.initiateTransfer({
      recipientCode: recipient.recipientCode,
      amount: netCents / 100,
      reference,
      reason: `MEALVEST student withdrawal ${withdrawalId}`,
    });
    if (initiated.status === "failed" || initiated.status === "reversed") {
      return await applyStudentFailure(withdrawalId, attemptNumber, reference,
        initiated.transferCode, "Paystack reported the payout as failed.", "PAYSTACK_PAYOUT_FAILED");
    }
    return await applyStudentProcessing(withdrawalId, attemptNumber, reference,
      initiated.transferCode, null, null);
  } catch (err) {
    const classified = classifyProviderSendError(err, "STUDENT_PAYOUT_SEND_FAILED", "Could not initiate this payout.");
    if (classified.definite) {
      return await applyStudentFailure(withdrawalId, attemptNumber, reference,
        null, classified.message, classified.code);
    }
    return await applyStudentProcessing(withdrawalId, attemptNumber, reference,
      null, null, netCents / 100, `Outcome unknown: ${classified.message}`);
  }
}

async function applyStudentProcessing(
  withdrawalId: string, attemptNumber: number, reference: string, providerTransactionId: string | null,
  feeKes: number | null, payoutAmountKes: number | null, reconciliationNote?: string
) {
  const feeStr = feeKes == null ? null : centsToStr(Math.round(feeKes * 100));
  const amountStr = payoutAmountKes == null ? null : centsToStr(Math.round(payoutAmountKes * 100));
  await pool.query(
    `UPDATE savings_withdrawal_attempts SET provider_transaction_id=COALESCE($3,provider_transaction_id),
       status='processing', provider_fee_amount=$4, provider_payout_amount=$5, updated_at=now()
     WHERE withdrawal_id=$1 AND attempt_number=$2`,
    [withdrawalId, attemptNumber, providerTransactionId, feeStr, amountStr]
  );
  const result = await pool.query(
    `UPDATE savings_withdrawals SET status='processing',
       provider_transaction_id=COALESCE($2,provider_transaction_id),
       provider_fee_amount=COALESCE($3,provider_fee_amount),
       provider_fee_status=CASE WHEN $3 IS NULL THEN provider_fee_status ELSE 'confirmed' END,
       provider_payout_amount=COALESCE($4,provider_payout_amount),
       provider_payout_amount_status=CASE WHEN $4 IS NULL THEN provider_payout_amount_status ELSE 'confirmed' END,
       reconciled_at=CASE WHEN $5 IS NULL THEN reconciled_at ELSE now() END,
       updated_at=now() WHERE id=$1 AND status='processing' RETURNING *`,
    [withdrawalId, providerTransactionId, feeStr, amountStr, reconciliationNote ?? null]
  );
  return result.rows[0] ?? (await pool.query("SELECT * FROM savings_withdrawals WHERE id=$1", [withdrawalId])).rows[0];
}

async function applyStudentSuccess(
  withdrawalId: string, attemptNumber: number, reference: string, providerTransactionId: string,
  feeKes: number | null, payoutAmountKes: number
) {
  const feeStr = feeKes == null ? null : centsToStr(Math.round(feeKes * 100));
  const amountStr = centsToStr(Math.round(payoutAmountKes * 100));
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE savings_withdrawal_attempts SET provider_transaction_id=$3, status='completed',
       provider_fee_amount=$4, provider_payout_amount=$5, updated_at=now()
       WHERE withdrawal_id=$1 AND attempt_number=$2`,
      [withdrawalId, attemptNumber, providerTransactionId, feeStr, amountStr]
    );
    const result = await client.query(
      `UPDATE savings_withdrawals SET status='completed', provider_transaction_id=$2,
       provider_fee_amount=COALESCE($3,provider_fee_amount),
       provider_fee_status=CASE WHEN $3 IS NULL THEN provider_fee_status ELSE 'confirmed' END,
       provider_payout_amount=$4, provider_payout_amount_status='confirmed',
       processed_at=now(), updated_at=now()
       WHERE id=$1 AND status='processing' RETURNING *`,
      [withdrawalId, providerTransactionId, feeStr, amountStr]
    );
    await client.query("COMMIT");
    return result.rows[0];
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function applyStudentFailure(
  withdrawalId: string, attemptNumber: number, reference: string,
  providerTransactionId: string | null, failureReason: string | null, failureCode: string
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE savings_withdrawal_attempts SET provider_transaction_id=$3, status='failed',
       failure_code=$4, failure_reason=$5, updated_at=now()
       WHERE withdrawal_id=$1 AND attempt_number=$2`,
      [withdrawalId, attemptNumber, providerTransactionId, failureCode, failureReason]
    );
    const result = await client.query(
      `UPDATE savings_withdrawals SET status='failed', provider_transaction_id=$2,
       failure_code=$3, failure_reason=$4, processed_at=now(), updated_at=now()
       WHERE id=$1 AND status='processing' RETURNING *`,
      [withdrawalId, providerTransactionId, failureCode, failureReason]
    );
    await client.query("COMMIT");
    return result.rows[0];
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function retryFailedWithdrawal(withdrawalId: string, adminId: string): Promise<any> {
  const found = await pool.query("SELECT status FROM savings_withdrawals WHERE id=$1", [withdrawalId]);
  if (!found.rows[0]) throw new ApiError(404, "WITHDRAWAL_NOT_FOUND", "No matching withdrawal found.");
  if (found.rows[0].status !== "failed") {
    throw new ApiError(409, "INVALID_TRANSITION", `This withdrawal is ${found.rows[0].status}; only failed withdrawals can be retried.`);
  }
  return submitWithdrawal(withdrawalId, adminId);
}

export async function applyCyzoraWithdrawalWebhook(
  eventName: string,
  providerTransactionId: string,
  reported: { amountKes: number | null; feeKes: number | null; failureReason?: string | null }
): Promise<any | null> {
  const found = await pool.query(
    "SELECT * FROM savings_withdrawals WHERE provider='cyzora' AND provider_transaction_id=$1",
    [providerTransactionId]
  );
  const w = found.rows[0];
  if (!w) return null;
  if (w.status !== "processing") return w;

  const attemptNumber = Number(w.submission_attempts || 1);
  if (eventName === "payout.failed") {
    return applyStudentFailure(w.id, attemptNumber, w.payout_reference, providerTransactionId,
      reported.failureReason ?? "Cyzora reported payout.failed.", "CYZORA_PAYOUT_FAILED");
  }
  if (eventName !== "payout.paid") return w;
  if (reported.amountKes != null && Math.round(reported.amountKes * 100) !== toCents(w.student_amount)) {
    return applyStudentFailure(w.id, attemptNumber, w.payout_reference, providerTransactionId,
      "Cyzora reported a different payout amount.", "PAYOUT_AMOUNT_MISMATCH");
  }
  if (reported.amountKes == null) return w;
  return applyStudentSuccess(w.id, attemptNumber, w.payout_reference, providerTransactionId,
    reported.feeKes, reported.amountKes);
}

export async function applyPaystackWithdrawalWebhook(reference: string): Promise<any | null> {
  const found = await pool.query(
    "SELECT id FROM savings_withdrawals WHERE provider='paystack' AND payout_reference=$1",
    [reference]
  );
  if (!found.rows[0]) return null;
  return refreshWithdrawal(found.rows[0].id);
}

export async function refreshWithdrawal(withdrawalId: string): Promise<any> {
  const result = await pool.query("SELECT * FROM savings_withdrawals WHERE id=$1", [withdrawalId]);
  const w = result.rows[0];
  if (!w) throw new ApiError(404, "WITHDRAWAL_NOT_FOUND", "No matching withdrawal found.");
  if (w.status !== "processing") return w;
  const attemptNumber = Number(w.submission_attempts || 1);
  if (w.provider === "paystack") {
    const verified = w.provider_transaction_id
      ? await transferService.verifyTransfer(w.provider_transaction_id)
      : await transferService.verifyTransferByReference(w.payout_reference);
    if (!verified) return w;
    if (verified.status === "failed") {
      return applyStudentFailure(w.id, attemptNumber, w.payout_reference, verified.transferCode,
        verified.failureReason, "PAYSTACK_PAYOUT_FAILED");
    }
    if (verified.status === "success") {
      if (verified.amountKes == null) return w;
      if (Math.round(verified.amountKes * 100) !== toCents(w.student_amount)) {
        return applyStudentFailure(w.id, attemptNumber, w.payout_reference, verified.transferCode,
          "Paystack reported a different payout amount.", "PAYOUT_AMOUNT_MISMATCH");
      }
      return applyStudentSuccess(w.id, attemptNumber, w.payout_reference, verified.transferCode,
        null, verified.amountKes);
    }
    return applyStudentProcessing(w.id, attemptNumber, w.payout_reference,
      verified.transferCode, null, verified.amountKes);
  }
  if (w.provider !== "cyzora" || !w.provider_transaction_id) return w;
  const verified = await cyzoraPayouts.getPayoutById(w.provider_transaction_id);
  const mapped = cyzoraPayouts.mapCyzoraPayoutStatus(verified.status);
  if (mapped === "successful") {
    if (verified.amountKes == null) return w;
    if (Math.round(verified.amountKes * 100) !== toCents(w.student_amount)) {
      return applyStudentFailure(withdrawalId, attemptNumber, w.payout_reference,
        verified.payoutId, "Cyzora reported a different payout amount.", "PAYOUT_AMOUNT_MISMATCH");
    }
    return applyStudentSuccess(withdrawalId, attemptNumber, w.payout_reference, verified.payoutId, verified.feeKes, verified.amountKes);
  }
  if (mapped === "failed") {
    return applyStudentFailure(withdrawalId, attemptNumber, w.provider_transaction_id,
      verified.payoutId, verified.failureReason, "CYZORA_PAYOUT_FAILED");
  }
  await pool.query("UPDATE savings_withdrawals SET reconciled_at=now(), updated_at=now() WHERE id=$1", [withdrawalId]);
  return (await pool.query("SELECT * FROM savings_withdrawals WHERE id=$1", [withdrawalId])).rows[0];
}
