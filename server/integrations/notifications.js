import { emailTemplates, getEmailConfig, sendResendEmail } from "./email.js";
import { getWhatsAppConfig, sendWhatsAppTemplate } from "./whatsapp.js";

/**
 * Persists a notification audit record into notification_logs without ever throwing.
 */
async function logNotification(pool, { channel, eventType, recipient, referenceId, result }) {
  if (!pool) return;
  try {
    await pool.query(
      `INSERT INTO notification_logs (channel, event_type, recipient, reference_id, status, provider_message_id, error_message)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        channel,
        String(eventType || "generic").slice(0, 60),
        String(recipient || "unknown").slice(0, 255),
        referenceId ? String(referenceId).slice(0, 80) : null,
        result?.status || "failed",
        result?.providerMessageId || null,
        result?.error ? String(result.error).slice(0, 500) : null,
      ]
    );
  } catch (err) {
    console.warn("[notification_logs]", err.message);
  }
}

async function dispatchEmail(pool, { eventType, to, template, referenceId }) {
  try {
    const result = await sendResendEmail({
      to,
      subject: template.subject,
      html: template.html,
      text: template.text,
    });
    await logNotification(pool, {
      channel: "email",
      eventType,
      recipient: to || "none",
      referenceId,
      result,
    });
    return result;
  } catch (err) {
    const fallback = { status: "failed", error: err?.message || "Email dispatch error" };
    await logNotification(pool, {
      channel: "email",
      eventType,
      recipient: to || "none",
      referenceId,
      result: fallback,
    });
    return fallback;
  }
}

async function dispatchWhatsApp(pool, { eventType, toPhone, templateName, bodyParams, referenceId }) {
  try {
    const result = await sendWhatsAppTemplate({ toPhone, templateName, bodyParams });
    await logNotification(pool, {
      channel: "whatsapp",
      eventType,
      recipient: toPhone || "none",
      referenceId,
      result,
    });
    return result;
  } catch (err) {
    const fallback = { status: "failed", error: err?.message || "WhatsApp dispatch error" };
    await logNotification(pool, {
      channel: "whatsapp",
      eventType,
      recipient: toPhone || "none",
      referenceId,
      result: fallback,
    });
    return fallback;
  }
}

export async function notifyPasswordReset(pool, { email, name, code }) {
  return dispatchEmail(pool, {
    eventType: "password_reset",
    to: email,
    template: emailTemplates.passwordReset({ name, code }),
    referenceId: email,
  });
}

export async function notifyWelcomeRegistration(pool, { email, name, customerId }) {
  return dispatchEmail(pool, {
    eventType: "welcome_registration",
    to: email,
    template: emailTemplates.welcomeRegistration({ name }),
    referenceId: customerId,
  });
}

export async function notifyBookingCreated(pool, { booking }) {
  const emailCfg = getEmailConfig();
  const waCfg = getWhatsAppConfig();
  const tasks = [
    dispatchEmail(pool, {
      eventType: "booking_confirmation",
      to: booking.customer_email,
      template: emailTemplates.bookingConfirmation({ booking }),
      referenceId: booking.booking_reference,
    }),
    dispatchWhatsApp(pool, {
      eventType: "booking_confirmation",
      toPhone: booking.customer_phone,
      templateName: waCfg.bookingTemplate,
      bodyParams: [
        booking.customer_name,
        booking.booking_reference,
        booking.vehicle_name,
        String(booking.pickup_date).slice(0, 10),
      ],
      referenceId: booking.booking_reference,
    }),
  ];

  if (emailCfg.adminNotificationEmail) {
    tasks.push(
      dispatchEmail(pool, {
        eventType: "admin_booking_alert",
        to: emailCfg.adminNotificationEmail,
        template: emailTemplates.adminAlert({
          headline: `New Booking ${booking.booking_reference}`,
          summaryLines: [
            `Vehicle: ${booking.vehicle_name}`,
            `Customer: ${booking.customer_name} (${booking.customer_phone})`,
            `Dates: ${String(booking.pickup_date).slice(0, 10)} to ${String(booking.return_date).slice(0, 10)}`,
            `Pickup Hub: ${booking.pickup_location}`,
            `Payment Status: ${booking.payment_status}`,
          ],
        }),
        referenceId: booking.booking_reference,
      })
    );
  }

  return Promise.allSettled(tasks);
}

export async function notifyOnlinePaymentCaptured(pool, { booking, paymentId, amountPaise }) {
  return dispatchEmail(pool, {
    eventType: "online_payment_receipt",
    to: booking.customer_email,
    template: emailTemplates.onlinePaymentReceipt({ booking, paymentId, amountPaise }),
    referenceId: booking.booking_reference,
  });
}

export async function notifyBookingCancelled(pool, { booking, reason }) {
  return dispatchEmail(pool, {
    eventType: "booking_cancellation",
    to: booking.customer_email,
    template: emailTemplates.bookingCancellation({ booking, reason }),
    referenceId: booking.booking_reference,
  });
}

export async function notifyRefundUpdate(pool, { booking, status, refundId, amountPaise }) {
  return dispatchEmail(pool, {
    eventType: "refund_update",
    to: booking.customer_email,
    template: emailTemplates.refundUpdate({ booking, status, refundId, amountPaise }),
    referenceId: booking.booking_reference,
  });
}

export async function notifyVendorApplication(pool, { vendor }) {
  const emailCfg = getEmailConfig();
  const tasks = [
    dispatchEmail(pool, {
      eventType: "vendor_application_received",
      to: vendor.email,
      template: emailTemplates.vendorApplicationReceived({ vendor }),
      referenceId: vendor.id,
    }),
  ];
  if (emailCfg.adminNotificationEmail) {
    tasks.push(
      dispatchEmail(pool, {
        eventType: "admin_vendor_alert",
        to: emailCfg.adminNotificationEmail,
        template: emailTemplates.adminAlert({
          headline: `New Vendor Partner Application: ${vendor.business_name}`,
          summaryLines: [
            `Owner: ${vendor.owner_name}`,
            `City: ${vendor.city}`,
            `Status: ${vendor.status}`,
          ],
        }),
        referenceId: vendor.id,
      })
    );
  }
  return Promise.allSettled(tasks);
}

export async function notifyVendorStatusDecision(pool, { vendor }) {
  return dispatchEmail(pool, {
    eventType: `vendor_${vendor.status}`,
    to: vendor.email,
    template: emailTemplates.vendorStatusDecision({ vendor }),
    referenceId: vendor.id,
  });
}

export async function notifyVehicleApprovalDecision(pool, { vendor, vehicle }) {
  if (!vendor?.email) return null;
  return dispatchEmail(pool, {
    eventType: `vehicle_${vehicle.approval_status}`,
    to: vendor.email,
    template: emailTemplates.vehicleApprovalDecision({ vendor, vehicle }),
    referenceId: vehicle.slug,
  });
}

export async function notifyVendorPayoutSettled(pool, { vendor, payout }) {
  if (!vendor?.email) return null;
  return dispatchEmail(pool, {
    eventType: "vendor_payout_settled",
    to: vendor.email,
    template: emailTemplates.vendorPayoutSettled({ vendor, payout }),
    referenceId: payout.id,
  });
}
