import axios from "axios";
import { ApiError } from "../middleware/errorHandler";
import { classifyProviderSendError, PayoutSendError } from "./payoutOutcome";
import { normalizeKenyanPhone } from "../lib/phone";
import { isCyzoraConfigured, cyzoraGet, cyzoraPost, kesToCents, centsToKes, mapCyzoraError } from "./cyzoraClient";

/**
 * Cyzora payouts — sends money FROM the MEALVEST Cyzora balance to a
 * hotel's registered settlement destination via POST /payouts. The
 * Cyzora counterpart of paystackTransferService.ts, called only from
 * hotelPayoutService's server-side payout flow: a secret
 * key can send money anywhere, so nothing here is reachable from a
 * student/hotel route or the browser.
 *
 * Status goes requested -> processing -> paid | failed. The final
 * state reaches us through the signed payout.paid / payout.failed
 * webhooks (payments.controller.cyzoraWebhook -> hotelPayoutService.
 * applyCyzoraPayoutWebhook). Live payouts need a verified Cyzora
 * business; with an sk_test_ key nothing moves real money.
 */

/** Cyzora's floor: 3000 cents = KES 30. */
export const CYZORA_PAYOUT_MIN_CENTS = 3000;

export type CyzoraDestinationType = "mobile" | "till" | "paybill" | "bank";
export type CyzoraWallet = "collections" | "payouts";

export interface CyzoraWalletBalances {
  collectionsKes: number;
  collectionsPendingKes: number;
  payoutsKes: number;
  apiPayoutWallet: CyzoraWallet;
}

export interface CyzoraDestination {
  destination_type: CyzoraDestinationType;
  phone?: string; // mobile
  short_code?: string; // till, paybill
  account_ref?: string; // paybill
  bank_code?: string; // bank (from GET /payout-banks)
  account_number?: string; // bank
  account_name?: string; // bank
}

/**
 * MEALVEST settlement methods (settlementMethodSchema.ts) -> Cyzora
 * destination types. `bank` is deliberately NOT mapped yet: the hotel
 * form stores a free-text bankName, while Cyzora needs a bank_code
 * from GET /payout-banks — guessing a match could send money to the
 * wrong bank, so bank-settled hotels report NOT_SUPPORTED and need a
 * manual payout until that mapping is confirmed against the docs.
 */
const SUPPORTED_METHODS = ["mpesa_till", "paybill", "send_money", "pochi_la_biashara"] as const;
type SupportedMethod = (typeof SUPPORTED_METHODS)[number];

export function isCyzoraPayoutSupported(method: string): method is SupportedMethod {
  return (SUPPORTED_METHODS as readonly string[]).includes(method);
}

interface HotelPaymentDetails {
  method: string;
  tillNumber?: string; // mpesa_till
  paybillNumber?: string; // paybill
  accountNumber?: string; // paybill (and bank)
  phoneNumber?: string; // send_money
  pochiPhoneNumber?: string; // pochi_la_biashara
}

function requireField(value: string | undefined, label: string): string {
  const v = (value ?? "").trim();
  if (!v) {
    throw new ApiError(400, "PAYOUT_DETAILS_INCOMPLETE", `This hotel's settlement details are missing its ${label}.`);
  }
  return v;
}

function requirePhone(value: string | undefined, label: string): string {
  const normalized = normalizeKenyanPhone(requireField(value, label));
  if (!normalized) {
    throw new ApiError(400, "PAYOUT_DETAILS_INVALID", `This hotel's ${label} is not a valid Kenyan M-Pesa number.`);
  }
  return normalized;
}

/** Builds the exact destination fields Cyzora's POST /payouts expects for a hotel's stored settlement details. */
export function buildCyzoraDestination(details: HotelPaymentDetails): CyzoraDestination {
  switch (details.method) {
    case "mpesa_till":
      return { destination_type: "till", short_code: requireField(details.tillNumber, "till number") };
    case "paybill":
      return {
        destination_type: "paybill",
        short_code: requireField(details.paybillNumber, "paybill number"),
        account_ref: requireField(details.accountNumber, "paybill account number"),
      };
    case "send_money":
      return { destination_type: "mobile", phone: requirePhone(details.phoneNumber, "M-Pesa phone number") };
    case "pochi_la_biashara":
      // Pochi la Biashara is an M-Pesa wallet addressed by phone number.
      return { destination_type: "mobile", phone: requirePhone(details.pochiPhoneNumber, "Pochi la Biashara number") };
    default:
      throw new ApiError(
        400,
        "PAYOUT_METHOD_NOT_SUPPORTED",
        `Automated Cyzora payout isn't available yet for the "${details.method}" settlement method — pay it out manually for now.`
      );
  }
}

export interface CyzoraPayoutResult {
  payoutId: string; // Cyzora's payout id — stored in hotel_payouts.transfer_code, matched by payout.* webhooks
  status: string; // Cyzora's own string (requested/processing/paid/failed) — mapped by the caller
  amountKes: number | null; // provider-reported destination amount, used to fail closed on mismatches
  feeKes: number | null; // Cyzora's processing fee, when the response reports one; recorded separately from MEALVEST commission
  failureReason: string | null;
  raw: unknown;
}

export type MappedCyzoraPayoutStatus = "processing" | "successful" | "failed" | "unknown";

function unwrap(body: any): any {
  if (body && typeof body === "object" && body.data && typeof body.data === "object" && !Array.isArray(body.data)) {
    return body.data;
  }
  return body ?? {};
}

export function parseCyzoraWalletBalances(value: unknown): CyzoraWalletBalances {
  const data = unwrap(value);
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new ApiError(502, "CYZORA_WALLET_RESPONSE_INVALID", "Cyzora returned an invalid wallet balance response.");
  }

  const balances = data as Record<string, unknown>;
  const rawCents = [balances.collections, balances.collections_pending, balances.payouts];
  const cents = rawCents.map((amount) => (typeof amount === "number" ? amount : NaN));
  const wallet = balances.api_payout_wallet;
  if (
    balances.currency !== "KES" ||
    cents.some((amount) => !Number.isSafeInteger(amount) || amount < 0) ||
    (wallet !== "collections" && wallet !== "payouts")
  ) {
    throw new ApiError(502, "CYZORA_WALLET_RESPONSE_INVALID", "Cyzora returned incomplete or invalid wallet balance fields.");
  }

  return {
    collectionsKes: centsToKes(cents[0]),
    collectionsPendingKes: centsToKes(cents[1]),
    payoutsKes: centsToKes(cents[2]),
    apiPayoutWallet: wallet,
  };
}

/** Reads the configured Cyzora wallet balances without initiating a payout. */
export async function getCyzoraWalletBalances(): Promise<CyzoraWalletBalances> {
  let raw: unknown;
  try {
    raw = await cyzoraGet("/wallets");
  } catch (err) {
    throw mapCyzoraError(err, "getWalletBalances", "Could not read Cyzora wallet balances.");
  }
  return parseCyzoraWalletBalances(raw);
}

/** Reads a provider failure message when Cyzora includes one; it is not guaranteed by the documented payout webhook schema. */
export function extractCyzoraPayoutFailureReason(value: unknown): string | null {
  const payout = unwrap(value);
  if (!payout || typeof payout !== "object" || Array.isArray(payout)) return null;

  const fields = payout as Record<string, unknown>;
  const candidates = [
    fields.failure_reason,
    fields.failure_message,
    fields.reason,
    fields.message,
    fields.error,
    fields.failure,
  ];

  for (const candidate of candidates) {
    const message =
      typeof candidate === "string"
        ? candidate
        : candidate && typeof candidate === "object" && !Array.isArray(candidate)
          ? ["message", "description", "detail", "error"].map((key) => (candidate as Record<string, unknown>)[key]).find((item) => typeof item === "string")
          : null;
    if (typeof message === "string" && message.trim()) {
      return message.trim().replace(/\s+/g, " ").slice(0, 500);
    }
  }

  return null;
}

/**
 * POST /payouts. `reference` is OUR hotel_payouts.transfer_reference
 * (PO-…) and goes out as the Idempotency-Key, so a retried "Pay out"
 * click or a network retry can never create a second real payout.
 * Status in the response is NOT final — a payout can still be
 * "requested"/"processing" here even when it will succeed; the real
 * outcome arrives via the payout.paid/payout.failed webhook.
 */
export async function createPayout(params: {
  amount: number; // whole KSh — converted to cents here, same boundary-only conversion as cyzoraProvider
  reference: string;
  destination: CyzoraDestination;
  description?: string;
  allowFractionalCents?: boolean;
}): Promise<CyzoraPayoutResult> {
  const amountCents = kesToCents(params.amount);
  if (!params.allowFractionalCents && amountCents % 100 !== 0) {
    throw new ApiError(400, "PAYOUT_AMOUNT_NOT_WHOLE_KES", "Cyzora payouts must be in whole Kenyan shillings; fractional entitlement must be carried forward.");
  }
  if (amountCents < CYZORA_PAYOUT_MIN_CENTS) {
    throw new ApiError(
      400,
      "PAYOUT_BELOW_MINIMUM",
      `Cyzora payouts must be at least KSh ${CYZORA_PAYOUT_MIN_CENTS / 100}; this hotel is owed KSh ${params.amount}.`
    );
  }
  const body: Record<string, unknown> = { amount: amountCents, ...params.destination };
  if (params.description) body.description = params.description;

  try {
    const raw = await cyzoraPost("/payouts", body, params.reference);
    const payout = unwrap(raw);
    if (!payout?.id) {
      console.error("[cyzoraPayoutService.createPayout] Payout response had no id:", raw);
      throw new PayoutSendError(false, "CYZORA_PAYOUT_FAILED", "Cyzora did not return a payout id.");
    }
    const reportedAmount = centsToKes(payout.amount);
    const fee = centsToKes(payout.fee ?? payout.fee_amount);
    return {
      payoutId: String(payout.id),
      status: String(payout.status ?? "requested"),
      amountKes: Number.isFinite(reportedAmount) ? reportedAmount : null,
      feeKes: Number.isFinite(fee) ? fee : null,
      failureReason: extractCyzoraPayoutFailureReason(payout),
      raw,
    };
  } catch (err) {
    if (!(err instanceof PayoutSendError)) mapCyzoraError(err, "createPayout", "Could not initiate this payout with Cyzora.");
    if (
      !(err instanceof PayoutSendError) &&
      axios.isAxiosError(err) &&
      err.response?.status === 503 &&
      isTemporarilyPausedDestination(extractCyzoraPayoutFailureReason(err.response.data) ?? "")
    ) {
      throw new PayoutSendError(
        true,
        "CYZORA_DESTINATION_TEMPORARILY_UNAVAILABLE",
        "Cyzora has temporarily paused payouts to this destination type. The hotel balance remains payable; retry after Cyzora restores the route."
      );
    }
    throw classifyProviderSendError(err, "CYZORA_PAYOUT_FAILED", "Could not initiate this payout with Cyzora.");
  }
}

function isTemporarilyPausedDestination(message: string): boolean {
  return /\b(till|paybill|bank)\b/i.test(message) && /\b(paused|pause|disabled|unavailable|not available)\b/i.test(message);
}

/** GET /payouts/{id}; this is read-only and never creates or retries a transfer. */
export async function getPayoutById(payoutId: string): Promise<CyzoraPayoutResult> {
  let raw: unknown;
  try {
    raw = await cyzoraGet(`/payouts/${encodeURIComponent(payoutId)}`);
  } catch (err) {
    throw mapCyzoraError(err, "getPayoutById", "Could not look up this payout with Cyzora.");
  }
  const payout = unwrap(raw);
  if (!payout || typeof payout !== "object" || String(payout.id ?? "") !== payoutId) {
    throw new ApiError(502, "CYZORA_PAYOUT_LOOKUP_INVALID", "Cyzora returned a payout record that did not match the requested ID.");
  }
  const amountCents = Number(payout.amount);
  const feeCents = Number(payout.fee ?? payout.fee_amount);
  return {
    payoutId,
    status: String(payout.status ?? ""),
    amountKes: Number.isSafeInteger(amountCents) && amountCents > 0 ? centsToKes(amountCents) : null,
    feeKes: Number.isSafeInteger(feeCents) && feeCents >= 0 ? centsToKes(feeCents) : null,
    failureReason: extractCyzoraPayoutFailureReason(payout),
    raw,
  };
}

/** GET /payouts/fee-preview?amount= — estimate only; never use this as a confirmed accounting fee. */
export async function previewPayoutFee(
  amountKes: number,
  destination: CyzoraDestinationType = "mobile",
  wallet?: CyzoraWallet
): Promise<{ feeKes: number | null; raw: unknown }> {
  try {
    const raw = await cyzoraGet("/payouts/fee-preview", {
      amount: kesToCents(amountKes),
      destination,
      ...(wallet ? { wallet } : {}),
    });
    const data = unwrap(raw);
    const fee = centsToKes(data?.fee ?? data?.fee_amount);
    return { feeKes: Number.isFinite(fee) ? fee : null, raw };
  } catch (err) {
    throw mapCyzoraError(err, "previewPayoutFee", "Could not preview the payout fee with Cyzora.");
  }
}

/** GET /payout-banks — the bank_code list a future `bank` destination mapping needs. Exposed for an admin lookup, not used by payouts yet (see buildCyzoraDestination). */
export async function listPayoutBanks(): Promise<unknown> {
  try {
    return await cyzoraGet("/payout-banks");
  } catch (err) {
    throw mapCyzoraError(err, "listPayoutBanks", "Could not load Cyzora's bank list.");
  }
}

/** Cyzora payout statuses -> hotel_payouts.status. */
export function mapCyzoraPayoutStatus(status: unknown): MappedCyzoraPayoutStatus {
  const s = String(status ?? "").toLowerCase();
  if (s === "paid") return "successful";
  if (s === "failed") return "failed";
  if (s === "requested" || s === "processing") return "processing";
  return "unknown";
}

export function isCyzoraPayoutConfigured(): boolean {
  return isCyzoraConfigured();
}
