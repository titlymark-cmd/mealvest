import crypto from "crypto";
import { env } from "../config/env";
import { ApiError } from "../middleware/errorHandler";
import * as model from "../models/hotelPayoutModel";
import { calculatePayoutAmounts } from "../lib/payoutAmounts";
import * as transferService from "./paystackTransferService";
import * as cyzoraPayouts from "./cyzoraPayoutService";
import * as notificationEvents from "./notificationEvents";
import { classifyProviderSendError } from "./payoutOutcome";

export type PayoutProviderName = "paystack" | "cyzora";

/**
 * Which provider a NEW payout goes through — follows
 * PAYMENT_PROVIDER_DEFAULT, same switch the student payment endpoints
 * use, so a deployment is "on Cyzora" or "on Paystack" as a whole.
 * Existing payout rows keep the provider they were created with.
 */
export function activePayoutProvider(): PayoutProviderName {
  return env.paymentProviderDefault === "cyzora" ? "cyzora" : "paystack";
}

export function isPayoutConfigured(): boolean {
  return activePayoutProvider() === "cyzora" ? cyzoraPayouts.isCyzoraPayoutConfigured() : transferService.isPayoutConfigured();
}

/** Settlement methods the ACTIVE provider can pay automatically — what the admin payout screen's "supported" flag should reflect. */
export function isPayoutSupported(method: string): boolean {
  return activePayoutProvider() === "cyzora" ? cyzoraPayouts.isCyzoraPayoutSupported(method) : transferService.isPayoutSupported(method);
}

export function generatePayoutReference(): string {
  // PO- prefix (payout) distinct from MV- (student payments) so the
  // two kinds of Paystack reference are never confused when reading
  // either dashboard's transaction list.
  return `PO-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
}

/** How long after a send attempt an unknown Paystack payout may be re-sent if Paystack confirms no transfer exists. */
export const UNKNOWN_RESEND_GRACE_MS = 5 * 60 * 1000;

function limits(): model.PayoutLimits {
  return { perPayoutMaxKes: env.payoutMaxAmountKes, dailyMaxKes: env.payoutDailyLimitKes };
}

function notifyFinal(row: model.HotelPayoutRow | null): void {
  if (row && (row.status === "successful" || row.status === "failed")) {
    notificationEvents.hotelPayoutStatusChanged(row.hotel_id, row.status, Number(row.amount));
  }
}

/**
 * The one function that starts a scheduled daily payout or an explicit
 * retry of a confirmed failed payout (H3).
 *
 *  1. Validates settlement details BEFORE claiming anything.
 *  2. Atomically claims every redeemed-but-unpaid order into ONE payout
 *     row with ONE stable reference (model.claimPendingOrdersForPayout).
 *     Over-limit payouts are created in 'review' and stop here.
 *  3. Sends it (submitPayout), where a timeout/5xx leaves the payout in
 *     'unknown' with its orders still claimed — never 'failed' — so it
 *     can only ever be reconciled under the SAME reference.
 */
export async function triggerPayout(hotelId: string, adminUserId: string): Promise<model.HotelPayoutRow> {
  return initiatePayout(hotelId, adminUserId, effectiveThresholdKes());
}

export async function retryFailedPayout(payoutId: string, adminUserId: string): Promise<model.HotelPayoutRow> {
  const previous = await model.getPayoutById(payoutId);
  if (!previous) throw new ApiError(404, "PAYOUT_NOT_FOUND", "No matching payout found.");
  if (previous.status !== "failed") {
    throw new ApiError(409, "INVALID_TRANSITION", `This payout is ${previous.status}; only a confirmed failed payout can be retried.`);
  }
  return initiatePayout(previous.hotel_id, adminUserId, effectiveThresholdKes(), true);
}

/**
 * Minimum accumulated balance before a payout is created: the business
 * threshold, never below the active provider's own
 * documented floor (Cyzora: KSh 30), so a mis-set env var cannot make us
 * send amounts the provider will refuse.
 */
export function effectiveThresholdKes(): number {
  const providerFloor = activePayoutProvider() === "cyzora" ? cyzoraPayouts.CYZORA_PAYOUT_MIN_CENTS / 100 : 0;
  return Math.max(env.autoPayoutThresholdKes, providerFloor);
}

/** Shared by scheduled payouts (adminUserId null) and admin-approved failed-payout retries. */
async function initiatePayout(
  hotelId: string,
  adminUserId: string | null,
  thresholdKes: number,
  allowDestinationRetry = false
): Promise<model.HotelPayoutRow> {
  const provider = activePayoutProvider();
  if (!isPayoutConfigured()) {
    throw new ApiError(503, "PAYOUT_NOT_CONFIGURED", `${provider === "cyzora" ? "Cyzora" : "Paystack"} is not configured on this server yet.`);
  }

  const hotel = await model.getHotelPaymentDetails(hotelId);
  if (!hotel || !hotel.payment_method) {
    throw new ApiError(404, "HOTEL_NOT_FOUND", "No settlement details found for this hotel.");
  }
  if (!isPayoutSupported(hotel.payment_method)) {
    throw new ApiError(
      400,
      "PAYOUT_METHOD_NOT_SUPPORTED",
      `Daily payout isn't available yet for this hotel's "${hotel.payment_method}" settlement method. Update the settlement details with MEALVEST support.`
    );
  }
  if (provider === "cyzora" && !allowDestinationRetry) {
    const blocked = await model.autoPayoutBlockReason(
      hotelId,
      env.autoPayoutMaxConsecutiveFailures,
      env.autoPayoutFailureCooldownMinutes
    );
    if (blocked === "destination_unavailable") {
      throw new ApiError(
        409,
        "PAYOUT_DESTINATION_TEMPORARILY_UNAVAILABLE",
        "Cyzora has paused this destination type. Keep the balance payable and use the explicit failed-payout retry after the provider confirms service is restored."
      );
    }
  }
  // Cyzora validates the destination BEFORE any orders are claimed.
  if (provider === "cyzora") cyzoraPayouts.buildCyzoraDestination(hotel.payment_details as any);

  const reference = generatePayoutReference();
  const claimed = await model.claimPendingOrdersForPayout(hotelId, reference, adminUserId, provider, limits(), thresholdKes);
  if (!claimed) {
    const bal = await model.getUnpaidBalance(hotelId);
    if (Number(bal.total) > 0 && Number(bal.total) < thresholdKes) {
      throw new ApiError(
        409,
        "BELOW_PAYOUT_THRESHOLD",
        `This hotel's unpaid balance (KSh ${bal.total}) is below the KSh ${thresholdKes} payout threshold; it keeps accumulating.`
      );
    }
    throw new ApiError(404, "NOTHING_TO_PAY_OUT", "This hotel has no redeemed orders awaiting payout right now.");
  }
  if (claimed.status === "review") {
    return claimed; // held for an admin decision — nothing is sent
  }
  return submitPayout(claimed.id);
}

export type AutoPayoutOutcome =
  | { action: "disabled" }
  | { action: "skipped"; reason: string; balance?: string }
  | { action: "below_threshold"; balance: string; threshold: number }
  | { action: "none" }
  | { action: "initiated"; payout: model.HotelPayoutRow };

/**
 * Scheduled payout evaluation for ONE hotel, called by dailyPayoutService
 * once its configured local time has arrived.
 *
 * It never throws and never pays anything it has not first claimed:
 * the balance, threshold test and order claim
 * threshold test and the order claim all happen inside
 * model.claimPendingOrdersForPayout's single transaction under the
 * hotel row lock, so concurrent evaluations pay each order at most
 * once. Everything before the claim is a cheap early-exit that moves
 * no money. The payout carries all previously unpaid earnings plus new
 * orders. Cyzora's whole-KES transfer amount and fractional carry-out are
 * recorded separately so no part of the hotel's entitlement is rounded away.
 */
export async function evaluateScheduledPayout(hotelId: string): Promise<AutoPayoutOutcome> {
  if (!env.autoPayoutsEnabled) return { action: "disabled" };
  try {
    const actual = await model.getHotelPayoutMode(hotelId);
    if (actual === null) return { action: "skipped", reason: "hotel_not_found" };
    if (actual !== "daily") return { action: "skipped", reason: "not_daily_mode" };
  } catch (err) {
    console.warn("[hotelPayoutService.evaluateScheduledPayout] could not read payout mode", { hotelId, message: (err as Error).message });
    return { action: "skipped", reason: "ERROR" };
  }
  return evaluateBalanceAndInitiate(hotelId);
}

async function evaluateBalanceAndInitiate(hotelId: string): Promise<AutoPayoutOutcome> {
  try {
    if (!isPayoutConfigured()) return { action: "skipped", reason: "not_configured" };
    const threshold = effectiveThresholdKes();

    const bal = await model.getUnpaidBalance(hotelId);
    if (Number(bal.total) <= 0) return { action: "none" };
    const transferable = calculatePayoutAmounts(bal.total, "0.00", activePayoutProvider()).amountKes;
    if (Number(transferable) < threshold) return { action: "below_threshold", balance: bal.total, threshold };

    const blocked = await model.autoPayoutBlockReason(hotelId, env.autoPayoutMaxConsecutiveFailures, env.autoPayoutFailureCooldownMinutes);
    if (blocked) return { action: "skipped", reason: blocked, balance: bal.total };

    const payout = await initiatePayout(hotelId, null, threshold);
    return { action: "initiated", payout };
  } catch (err) {
    // Settlement details missing/unsupported, or a concurrent evaluation
    // already holds an unsent payout (409). Nothing was claimed or sent.
    const code = err instanceof ApiError ? err.code : "ERROR";
    if (code === "NOTHING_TO_PAY_OUT" || code === "BELOW_PAYOUT_THRESHOLD") return { action: "none" };
    if (code !== "PAYOUT_ALREADY_PENDING") {
      console.warn("[hotelPayoutService.evaluateScheduledPayout] not initiated", { hotelId, code, message: (err as Error).message });
    }
    return { action: "skipped", reason: code };
  }
}

/**
 * Sends a 'pending' or 'approved' payout to its provider. Safe against
 * concurrent calls: model.markSubmitting lets exactly one caller move
 * the row to 'unknown' and send; the others just get the current row.
 */
export async function submitPayout(payoutId: string): Promise<model.HotelPayoutRow> {
  const payout = await model.getPayoutById(payoutId);
  if (!payout) throw new ApiError(404, "PAYOUT_NOT_FOUND", "No matching payout found.");
  if (payout.status !== "pending" && payout.status !== "approved") return payout;

  const hotel = await model.getHotelPaymentDetails(payout.hotel_id);
  if (!hotel || !hotel.payment_method) {
    return (await model.transitionToFinal(payout.id, "failed", ["pending", "approved"], {
      failureReason: "No settlement details found for this hotel.",
    })) ?? payout;
  }

  // Pre-send steps move no money, so ANY failure here is a confirmed
  // failure: the payout is closed and its orders released.
  let recipientCode: string | null = null;
  let destination: cyzoraPayouts.CyzoraDestination | null = null;
  try {
    if (payout.provider === "cyzora") {
      destination = cyzoraPayouts.buildCyzoraDestination(hotel.payment_details as any);
    } else {
      recipientCode = hotel.paystack_recipient_code;
      if (!recipientCode) {
        const created = await transferService.createRecipient(hotel.payment_details as any);
        recipientCode = created.recipientCode;
        await model.saveRecipientCode(payout.hotel_id, recipientCode);
      }
    }
  } catch (err) {
    return (await model.transitionToFinal(payout.id, "failed", ["pending", "approved"], {
      failureReason: err instanceof Error ? err.message : "Could not prepare the payout.",
    })) ?? payout;
  }

  const sending = await model.markSubmitting(payout.id);
  if (!sending) {
    return (await model.getPayoutById(payout.id)) ?? payout; // someone else is sending it
  }
  return sendOnce(sending, { recipientCode, destination });
}

/**
 * One provider call for a payout that is already in 'unknown' (we own
 * the send). Always uses the payout's OWN transfer_reference as the
 * provider reference / Idempotency-Key.
 */
async function sendOnce(
  payout: model.HotelPayoutRow,
  ctx: { recipientCode: string | null; destination: cyzoraPayouts.CyzoraDestination | null }
): Promise<model.HotelPayoutRow> {
  const amount = Number(payout.amount);
  try {
    if (payout.provider === "cyzora") {
      const initiated = await cyzoraPayouts.createPayout({
        amount,
        reference: payout.transfer_reference,
        destination: ctx.destination!,
        description: `MEALVEST payout — ${payout.amount} KES`,
      });
      const status = cyzoraPayouts.mapCyzoraPayoutStatus(initiated.status);
      if (status === "failed") {
        return await applySendResult(payout, status, initiated.payoutId, null, null, null, initiated.failureReason);
      }
      if (status === "unknown") {
        if (initiated.feeKes != null) await model.recordConfirmedProviderFee(payout.id, initiated.feeKes);
        const unknown = await model.recordUnknownOutcome(
          payout.id,
          `Cyzora accepted the request with an unrecognised status "${initiated.status}". Reconcile by provider payout ID; no transfer will be re-submitted.`,
          initiated.payoutId
        );
        if (initiated.amountKes != null && Number.isFinite(initiated.amountKes) && initiated.amountKes > 0) {
          await model.recordConfirmedProviderAmount(payout.id, initiated.amountKes);
        }
        return unknown ?? (await model.getPayoutById(payout.id)) ?? payout;
      }
      if (initiated.amountKes == null || Math.round(initiated.amountKes * 100) !== Math.round(amount * 100)) {
        const reason = initiated.amountKes == null
          ? "Cyzora accepted the request but did not report the destination amount; payout remains unresolved."
          : `Cyzora reported KSh ${initiated.amountKes} to the destination; expected KSh ${amount}. Payout remains unresolved.`;
        console.error("[hotelPayoutService] Cyzora payout amount is unconfirmed or mismatched", {
          payoutId: payout.id,
          expectedAmount: amount,
          providerAmount: initiated.amountKes,
        });
        return (
          (await model.recordCyzoraAmountMismatch(
            payout.id,
            initiated.payoutId,
            initiated.amountKes,
            initiated.feeKes,
            reason
          )) ?? payout
        );
      }
      return await applySendResult(
        payout,
        status,
        initiated.payoutId,
        null,
        initiated.feeKes,
        initiated.amountKes,
        initiated.failureReason
      );
    }

    const initiated = await transferService.initiateTransfer({
      recipientCode: ctx.recipientCode!,
      amount,
      reference: payout.transfer_reference,
      reason: `MEALVEST payout — ${payout.amount} KES`,
    });
    const mapped = initiated.status === "success" ? "successful" : initiated.status === "failed" ? "failed" : "processing";
    return await applySendResult(payout, mapped, initiated.transferCode, ctx.recipientCode, null);
  } catch (err) {
    const classified = classifyProviderSendError(err, "PAYOUT_SEND_FAILED", "Could not send this payout.");
    if (classified.definite) {
      const row = await model.transitionToFinal(payout.id, "failed", ["unknown"], {
        failureReason: classified.message,
        failureCode: classified.code,
      });
      notifyFinal(row);
      return row ?? (await model.getPayoutById(payout.id)) ?? payout;
    }
    console.warn("[hotelPayoutService] payout outcome UNKNOWN — will reconcile under the same reference", {
      payoutId: payout.id,
      reference: payout.transfer_reference,
      reason: classified.message,
    });
    return (await model.recordUnknownOutcome(payout.id, `Outcome unknown: ${classified.message}`)) ?? payout;
  }
}

async function applySendResult(
  payout: model.HotelPayoutRow,
  status: "processing" | "successful" | "failed",
  transferCode: string | null,
  recipientCode: string | null,
  providerFeeKes: number | null = null,
  providerAmountKes: number | null = null,
  providerFailureReason: string | null = null
): Promise<model.HotelPayoutRow> {
  if (status === "failed") {
    const row = await model.transitionToFinal(payout.id, "failed", ["unknown"], {
      failureReason: providerFailureReason ?? (payout.provider === "cyzora"
        ? "Cyzora reported payout.failed; no failure detail was included."
        : "Provider reported the payout as failed"),
      transferCode,
    });
    notifyFinal(row);
    return row ?? payout;
  }

  const accepted = await model.recordSendAccepted(payout.id, {
    status,
    transferCode,
    recipientCode,
    providerFeeAmount: providerFeeKes,
    providerPayoutAmount: providerAmountKes,
  });
  if (status === "successful") notifyFinal(accepted);
  return accepted ?? (await model.getPayoutById(payout.id)) ?? payout;
}

/**
 * Applies a signature-verified Cyzora payout.paid / payout.failed event.
 * Idempotent: only a payout still awaiting its outcome ('processing' or
 * 'unknown') is moved, and orders are released at most once.
 */
export async function applyCyzoraPayoutWebhook(
  eventName: string,
  cyzoraPayoutId: string,
  reported: { amountKes: number | null; feeKes: number | null; failureReason?: string | null } = {
    amountKes: null,
    feeKes: null,
  }
): Promise<model.HotelPayoutRow | null> {
  let payout = await model.getPayoutByProviderId("cyzora", cyzoraPayoutId);
  if (!payout) {
    // A payout this app never created, or the webhook beat our own
    // transfer_code write — null makes the controller answer 404 and
    // Cyzora's retry lands after the row is written.
    console.warn("[hotelPayoutService.applyCyzoraPayoutWebhook] No hotel_payouts row for Cyzora payout id:", cyzoraPayoutId);
    return null;
  }

  if (eventName === "payout.paid" && reported.feeKes != null) {
    if (!Number.isFinite(reported.feeKes) || reported.feeKes < 0) {
      console.error("[hotelPayoutService.applyCyzoraPayoutWebhook] Invalid provider-reported fee; fee remains unknown", {
        payoutId: payout.id,
      });
    } else {
      const previousFee = payout.provider_fee_status === "confirmed" ? Number(payout.provider_fee_amount) : null;
      const updated = await model.recordConfirmedProviderFee(payout.id, reported.feeKes);
      if (previousFee != null && Math.round(previousFee * 100) !== Math.round(reported.feeKes * 100)) {
        console.error("[hotelPayoutService.applyCyzoraPayoutWebhook] Conflicting confirmed provider fee; preserving the first value", {
          payoutId: payout.id,
          recordedFee: previousFee,
          webhookFee: reported.feeKes,
        });
      }
      payout = updated ?? payout;
    }
  }

  if (eventName === "payout.paid") {
    if (reported.amountKes != null && Number.isFinite(reported.amountKes) && reported.amountKes > 0) {
      const previousAmount = payout.provider_payout_amount_status === "confirmed" ? Number(payout.provider_payout_amount) : null;
      const updated = await model.recordConfirmedProviderAmount(payout.id, reported.amountKes);
      if (previousAmount != null && Math.round(previousAmount * 100) !== Math.round(reported.amountKes * 100)) {
        console.error("[hotelPayoutService.applyCyzoraPayoutWebhook] Conflicting provider payout amount; preserving the first value", {
          payoutId: payout.id,
          recordedAmount: previousAmount,
          webhookAmount: reported.amountKes,
        });
      }
      payout = updated ?? payout;
    } else {
      console.error("[hotelPayoutService.applyCyzoraPayoutWebhook] Invalid provider payout amount; payout remains unresolved", {
        payoutId: payout.id,
        providerAmount: reported.amountKes,
      });
    }

    const expectedCents = Math.round(Number(payout.amount) * 100);
    const reportedCents = reported.amountKes == null ? NaN : Math.round(reported.amountKes * 100);
    const storedProviderCents = payout.provider_payout_amount_status === "confirmed"
      ? Math.round(Number(payout.provider_payout_amount) * 100)
      : reportedCents;
    if (!Number.isFinite(reportedCents) || reportedCents !== expectedCents || storedProviderCents !== reportedCents) {
      console.error("[hotelPayoutService.applyCyzoraPayoutWebhook] Cyzora payout amount is missing or mismatched; payout remains unresolved", {
        payoutId: payout.id,
        expectedAmount: payout.amount,
        providerAmount: reported.amountKes,
        storedProviderAmount: payout.provider_payout_amount,
      });
      return payout;
    }
  }

  if (payout.status !== "processing" && payout.status !== "unknown") {
    // Final already (duplicate/late event) or never sent: idempotent no-op — a final status is never reverted.
    if ((payout.status === "successful" && eventName === "payout.failed") || (payout.status === "failed" && eventName === "payout.paid")) {
      console.error("[hotelPayoutService.applyCyzoraPayoutWebhook] CONFLICTING event for a finalized payout — needs manual review", {
        event: eventName,
        payoutId: payout.id,
        currentStatus: payout.status,
      });
    }
    return payout;
  }

  const finalStatus = eventName === "payout.paid" ? "successful" : eventName === "payout.failed" ? "failed" : null;
  if (!finalStatus) {
    // Not a final event we recognise. This used to be silent, which
    // would leave the payout in 'processing' indefinitely if Cyzora's
    // real final event is named differently. Make it loud (no secrets).
    console.error("[hotelPayoutService.applyCyzoraPayoutWebhook] UNRECOGNISED payout event — payout left unchanged", {
      event: eventName,
      payoutId: payout.id,
      currentStatus: payout.status,
    });
    return payout;
  }

  const result = await model.transitionToFinal(payout.id, finalStatus, ["processing", "unknown"], {
    failureReason: finalStatus === "failed"
      ? reported.failureReason ?? "Cyzora reported payout.failed; no failure detail was included."
      : null,
  });
  if (!result) return (await model.getPayoutById(payout.id)) ?? payout; // lost a race with a duplicate delivery
  notifyFinal(result);
  return result;
}

/**
 * Re-checks an unresolved payout against the provider, under its OWN
 * reference. Used by the admin "Refresh status" action, the Paystack
 * transfer.* webhook and the reconciliation cron. Never creates a new
 * reference. Paystack may safely re-send after its lookup confirms no
 * transfer exists; Cyzora reconciliation is GET-only and never re-sends.
 */
export async function verifyPayout(payoutId: string): Promise<model.HotelPayoutRow | null> {
  const payout = await model.getPayoutById(payoutId);
  if (!payout) throw new ApiError(404, "PAYOUT_NOT_FOUND", "No matching payout found.");
  if (payout.status !== "processing" && payout.status !== "unknown") return payout;

  if (payout.provider === "cyzora") {
    if (!payout.transfer_code) {
      const reason =
        "Cyzora payout ID is missing. Its API documents lookup by payout ID, but not lookup by Mealvest's Idempotency-Key/reference; no automatic transfer retry will be made.";
      console.error("[hotelPayoutService.verifyPayout] Cyzora payout remains unresolved without provider ID", {
        payoutId: payout.id,
        reference: payout.transfer_reference,
      });
      return payout.status === "unknown"
        ? (await model.recordUnknownOutcome(payout.id, reason)) ?? payout
        : (await model.recordReconciliationNote(payout.id, reason)) ?? payout;
    }

    let verified: cyzoraPayouts.CyzoraPayoutResult;
    try {
      verified = await cyzoraPayouts.getPayoutById(payout.transfer_code);
    } catch (err) {
      await model.recordReconciliationNote(payout.id, `Cyzora read-only payout lookup failed: ${(err as Error).message}`);
      throw err;
    }
    const status = cyzoraPayouts.mapCyzoraPayoutStatus(verified.status);
    if (status === "successful" || status === "failed") {
      return (await applyCyzoraPayoutWebhook(
        status === "successful" ? "payout.paid" : "payout.failed",
        verified.payoutId,
        {
          amountKes: verified.amountKes,
          feeKes: verified.feeKes,
          failureReason: verified.failureReason,
        }
      )) ?? (await model.getPayoutById(payout.id));
    }
    if (verified.feeKes != null) await model.recordConfirmedProviderFee(payout.id, verified.feeKes);
    if (verified.amountKes != null) await model.recordConfirmedProviderAmount(payout.id, verified.amountKes);
    if (status === "unknown") {
      const reason = `Cyzora lookup returned unrecognised status "${verified.status}". The payout remains unresolved.`;
      return payout.status === "unknown"
        ? (await model.recordUnknownOutcome(payout.id, reason, verified.payoutId)) ?? (await model.getPayoutById(payout.id)) ?? payout
        : (await model.recordReconciliationNote(payout.id, reason)) ?? (await model.getPayoutById(payout.id)) ?? payout;
    }
    if (payout.status === "unknown") {
      return (await model.recordSendAccepted(payout.id, {
        status: "processing",
        transferCode: verified.payoutId,
        providerFeeAmount: verified.feeKes,
        providerPayoutAmount: verified.amountKes,
      })) ?? (await model.getPayoutById(payout.id)) ?? payout;
    }
    await model.touchReconciled(payout.id);
    return (await model.getPayoutById(payout.id)) ?? payout;
  }

  // Paystack
  let verified: transferService.VerifyTransferResult | null;
  try {
    verified = payout.transfer_code
      ? await transferService.verifyTransfer(payout.transfer_code)
      : await transferService.verifyTransferByReference(payout.transfer_reference);
  } catch (err) {
    await model.touchReconciled(payout.id);
    throw err;
  }

  if (!verified) {
    // Paystack has no transfer with our reference.
    if (payout.status !== "unknown" || !graceElapsed(payout)) return payout;
    const recipientCode = payout.recipient_code ?? (await model.getHotelPaymentDetails(payout.hotel_id))?.paystack_recipient_code ?? null;
    if (!recipientCode) {
      return (await model.recordUnknownOutcome(payout.id, "Cannot re-send: no Paystack recipient on file")) ?? payout;
    }
    await model.recordResendAttempt(payout.id);
    return sendOnce(payout, { recipientCode, destination: null });
  }

  if (verified.status === "pending") {
    if (payout.status === "unknown") {
      return (await model.recordSendAccepted(payout.id, { status: "processing", transferCode: verified.transferCode })) ?? payout;
    }
    await model.touchReconciled(payout.id);
    return payout;
  }

  const finalStatus = verified.status === "success" ? "successful" : "failed";
  const result = await model.transitionToFinal(payout.id, finalStatus, ["processing", "unknown"], {
    failureReason: verified.failureReason,
    transferCode: verified.transferCode,
  });
  notifyFinal(result);
  return result ?? (await model.getPayoutById(payout.id));
}

function graceElapsed(payout: model.HotelPayoutRow): boolean {
  const sentAt = payout.submitted_at ? new Date(payout.submitted_at).getTime() : new Date(payout.updated_at).getTime();
  return Date.now() - sentAt >= UNKNOWN_RESEND_GRACE_MS;
}

/**
 * review -> approved -> sent. Approval policy (M8): a payout held for
 * review (over PAYOUT_MAX_AMOUNT_KES, or pushing the day over
 * PAYOUT_DAILY_LIMIT_KES) must be approved by a DIFFERENT administrator
 * than the one who initiated it. Payouts within the limits are sent
 * directly by the initiating admin, as before.
 */
export async function approveAndSubmitPayout(payoutId: string, adminUserId: string): Promise<model.HotelPayoutRow> {
  const approved = await model.approvePayout(payoutId, adminUserId);
  if (!approved) {
    const current = await model.getPayoutById(payoutId);
    if (!current) throw new ApiError(404, "PAYOUT_NOT_FOUND", "No matching payout found.");
    if (current.status === "review" && current.initiated_by_admin_id === adminUserId) {
      throw new ApiError(403, "DUAL_APPROVAL_REQUIRED", "Another administrator must approve a payout you initiated.");
    }
    throw new ApiError(409, "INVALID_TRANSITION", `This payout is ${current.status} and cannot be approved.`);
  }
  return submitPayout(approved.id);
}

/** Cancels a payout that was never sent (review/approved) and releases its orders. */
export async function cancelPayout(payoutId: string, adminUserId: string): Promise<model.HotelPayoutRow> {
  const row = await model.transitionToFinal(payoutId, "cancelled", ["review", "approved"], {
    adminId: adminUserId,
    failureReason: "Cancelled by an administrator before sending",
  });
  if (!row) {
    const current = await model.getPayoutById(payoutId);
    if (!current) throw new ApiError(404, "PAYOUT_NOT_FOUND", "No matching payout found.");
    throw new ApiError(409, "INVALID_TRANSITION", `This payout is ${current.status} and cannot be cancelled.`);
  }
  return row;
}
