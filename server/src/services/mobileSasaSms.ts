import { env } from "../config/env";
import { SmsDeliveryError, SmsProvider, SendSmsParams, SendSmsResult } from "./smsProvider";

/** Mobile Sasa SMS API. The scoped token and sender ID are server-only. */
export class MobileSasaSmsProvider implements SmsProvider {
  async sendSMS(params: SendSmsParams): Promise<SendSmsResult> {
    let response: Response;
    try {
      response = await fetch(`${env.mobileSasaBaseUrl.replace(/\/+$/, "")}/v1/send/message`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.mobileSasaApiToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          senderID: env.mobileSasaSenderId,
          phone: params.phoneNumber,
          message: params.message,
        }),
      });
    } catch {
      throw new SmsDeliveryError("network", "Mobile Sasa could not be reached. The request is still saved; try sending the invitation again.");
    }

    const data = await response.json().catch(() => ({})) as {
      status?: boolean; responseCode?: string; message?: string; messageId?: string;
    };
    if (!response.ok || data.status !== true || !data.messageId) {
      const message = String(data.message || "Mobile Sasa rejected the SMS request.");
      const reason = /balance|credit|unit/i.test(message) ? "insufficient_balance"
        : /sender/i.test(message) ? "invalid_sender"
        : /opted out|blacklist|blocked/i.test(message) ? "blocked"
        : /phone|number/i.test(message) ? "invalid_number"
        : response.status === 401 || response.status === 403 ? "auth"
        : "provider";
      throw new SmsDeliveryError(reason, message);
    }
    return { providerMessageId: data.messageId, raw: data };
  }
}

export function isMobileSasaConfigured(): boolean {
  return Boolean(env.mobileSasaApiToken && env.mobileSasaSenderId);
}
