const GRAPH_API_BASE = "https://graph.facebook.com/v20.0";

export function getWhatsAppConfig() {
  const token = String(process.env.WHATSAPP_CLOUD_ACCESS_TOKEN || "").trim();
  const phoneNumberId = String(process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
  const bookingTemplate = String(process.env.WHATSAPP_TEMPLATE_BOOKING || "").trim();
  const fallbackNumber = String(process.env.WHATSAPP_NUMBER || "916390000439").replace(/\D/g, "");
  return {
    cloudApiEnabled: Boolean(token && phoneNumberId),
    hasBookingTemplate: Boolean(bookingTemplate),
    bookingTemplate: bookingTemplate || null,
    fallbackWaMeNumber: fallbackNumber || "916390000439",
  };
}

export function normalizeIndianPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

/**
 * Sends an approved Meta WhatsApp Business Cloud API template message.
 * Never sends without valid credentials & template name; safely returns "skipped".
 */
export async function sendWhatsAppTemplate({ toPhone, templateName, bodyParams = [] }) {
  const cfg = getWhatsAppConfig();
  const normalizedPhone = normalizeIndianPhone(toPhone);
  if (!normalizedPhone) {
    return { status: "skipped", error: "Invalid recipient phone number." };
  }
  if (!cfg.cloudApiEnabled) {
    return {
      status: "skipped",
      error: "WhatsApp Cloud API not configured (WHATSAPP_CLOUD_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID missing).",
    };
  }
  if (!templateName) {
    return {
      status: "skipped",
      error: "Approved WhatsApp template name not configured.",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const phoneNumberId = String(process.env.WHATSAPP_PHONE_NUMBER_ID).trim();
    const token = String(process.env.WHATSAPP_CLOUD_ACCESS_TOKEN).trim();
    const res = await fetch(`${GRAPH_API_BASE}/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: normalizedPhone,
        type: "template",
        template: {
          name: templateName,
          language: { code: "en" },
          components:
            bodyParams.length > 0
              ? [
                  {
                    type: "body",
                    parameters: bodyParams.map((p) => ({ type: "text", text: String(p ?? "") })),
                  },
                ]
              : [],
        },
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        status: "failed",
        error: data?.error?.message || `WhatsApp Cloud API HTTP ${res.status}`,
      };
    }
    return {
      status: "sent",
      providerMessageId: data?.messages?.[0]?.id || null,
      error: null,
    };
  } catch (err) {
    return {
      status: "failed",
      error: err?.message || "WhatsApp transport error",
    };
  } finally {
    clearTimeout(timer);
  }
}
