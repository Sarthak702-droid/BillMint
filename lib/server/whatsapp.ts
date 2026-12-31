/**
 * Optional Meta WhatsApp Cloud API transport for automated server-side
 * payment reminders.
 *
 * When `WHATSAPP_ACCESS_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` are NOT set,
 * callers seamlessly fall back to queueing safe `https://wa.me/...` deep links.
 *
 * Optional env vars:
 * - `WHATSAPP_API_VERSION` (defaults to "v21.0")
 * - `WHATSAPP_REMINDER_TEMPLATE_NAME` (approved Meta utility template name;
 *   when omitted, sends a plain text message — only valid within the 24h
 *   customer-service window on WhatsApp Cloud API).
 * - `WHATSAPP_TEMPLATE_LANG` (defaults to "en")
 */

const DEFAULT_API_VERSION = "v21.0";
const DEFAULT_TEMPLATE_LANG = "en";
const REQUEST_TIMEOUT_MS = 12_000;

export type WhatsappConfig = {
    enabled: boolean;
    apiVersion: string;
    phoneNumberId: string;
    accessToken: string;
    templateName: string | null;
    templateLang: string;
};

export function getWhatsappConfig(): WhatsappConfig {
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || "";
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || "";
    const rawVersion = process.env.WHATSAPP_API_VERSION?.trim() || DEFAULT_API_VERSION;
    const apiVersion = /^v\d+\.\d+$/.test(rawVersion) ? rawVersion : DEFAULT_API_VERSION;
    const templateName = process.env.WHATSAPP_REMINDER_TEMPLATE_NAME?.trim() || null;
    const templateLang = process.env.WHATSAPP_TEMPLATE_LANG?.trim() || DEFAULT_TEMPLATE_LANG;

    return {
        enabled: accessToken.length > 0 && /^\d{5,32}$/.test(phoneNumberId),
        apiVersion,
        phoneNumberId,
        accessToken,
        templateName,
        templateLang,
    };
}

export function isWhatsappCloudApiConfigured(): boolean {
    return getWhatsappConfig().enabled;
}

/**
 * Normalizes a phone number to WhatsApp Cloud API digits-only E.164 format.
 * 10-digit Indian mobile numbers are prefixed with `91`.
 */
export function normalizeWhatsappRecipient(rawPhone: string | null | undefined): string | null {
    if (!rawPhone || typeof rawPhone !== "string") return null;
    const trimmed = rawPhone.trim();
    const isExplicitInternational = trimmed.startsWith("+") || trimmed.startsWith("00");
    let digits = trimmed.replace(/\D/g, "");
    if (trimmed.startsWith("00") && digits.startsWith("00")) {
        digits = digits.slice(2);
    }
    // Preserve explicit international numbers (e.g. +65 8123 4567 -> 6581234567).
    if (isExplicitInternational) {
        if (digits.length >= 8 && digits.length <= 15) {
            return digits;
        }
        return null;
    }
    if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
        return `91${digits}`;
    }
    if (digits.length >= 11 && digits.length <= 15) {
        return digits;
    }
    return null;
}

export type WhatsappSendResult =
    | { ok: true; messageId: string | null }
    | { ok: false; unconfigured?: boolean; error: string };

export async function sendWhatsappReminderViaCloudApi(params: {
    phone: string | null | undefined;
    clientName: string;
    invoiceNumber: string;
    amountDueText: string;
    dueDateText: string;
    sellerName: string;
    messageText: string;
    timeoutMs?: number;
}): Promise<WhatsappSendResult> {
    const config = getWhatsappConfig();
    if (!config.enabled) {
        return {
            ok: false,
            unconfigured: true,
            error: "WhatsApp Cloud API is not configured on this server.",
        };
    }

    const recipient = normalizeWhatsappRecipient(params.phone);
    if (!recipient) {
        return {
            ok: false,
            error: "Client phone number is missing or invalid for WhatsApp Cloud API.",
        };
    }

    const sanitizeParam = (value: string, maxLen: number) =>
        value.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, maxLen) || "—";

    const payload = config.templateName
        ? {
              messaging_product: "whatsapp",
              recipient_type: "individual",
              to: recipient,
              type: "template",
              template: {
                  name: config.templateName,
                  language: { code: config.templateLang },
                  components: [
                      {
                          type: "body",
                          parameters: [
                              { type: "text", text: sanitizeParam(params.clientName, 80) },
                              { type: "text", text: sanitizeParam(params.invoiceNumber, 50) },
                              { type: "text", text: sanitizeParam(params.amountDueText, 40) },
                              { type: "text", text: sanitizeParam(params.dueDateText, 30) },
                              { type: "text", text: sanitizeParam(params.sellerName, 80) },
                          ],
                      },
                  ],
              },
          }
        : {
              messaging_product: "whatsapp",
              recipient_type: "individual",
              to: recipient,
              type: "text",
              text: {
                  preview_url: false,
                  body: params.messageText.trim().slice(0, 4000),
              },
          };

    const url = `https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/messages`;
    const timeoutMs = Math.max(2_000, Math.min(20_000, params.timeoutMs ?? REQUEST_TIMEOUT_MS));

    try {
        const res = await fetch(url, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${config.accessToken}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(timeoutMs),
            cache: "no-store",
        });

        if (!res.ok) {
            const errBody = await res.text().catch(() => "");
            return {
                ok: false,
                error: `WhatsApp API error (${res.status}): ${errBody.slice(0, 180)}`,
            };
        }

        const data = (await res.json().catch(() => ({}))) as {
            messages?: Array<{ id?: string }>;
        };
        return {
            ok: true,
            messageId: data.messages?.[0]?.id ?? null,
        };
    } catch (err) {
        return {
            ok: false,
            error:
                err instanceof Error
                    ? `WhatsApp API request failed: ${err.message.slice(0, 140)}`
                    : "WhatsApp API request failed.",
        };
    }
}
