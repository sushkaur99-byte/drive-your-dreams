const RESEND_API_URL = "https://api.resend.com/emails";

export function getEmailConfig() {
  const provider = String(process.env.EMAIL_PROVIDER || "resend").trim().toLowerCase();
  const apiKey = String(process.env.RESEND_API_KEY || "").trim();
  const from = String(process.env.EMAIL_FROM || "").trim();
  const adminEmail = String(process.env.ADMIN_NOTIFICATION_EMAIL || "").trim();
  const enabled = provider === "resend" && Boolean(apiKey && from);
  return {
    provider,
    enabled,
    from: from || null,
    adminNotificationEmail: adminEmail || null,
  };
}

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatInr(amount) {
  return `₹${new Intl.NumberFormat("en-IN").format(Math.round(Number(amount) || 0))}`;
}

function wrapHtml({ title, preheader, bodyHtml }) {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f7f1e8;font-family:Georgia,serif;color:#2b1a12;">
  <div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preheader || title)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f7f1e8;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:14px;border:1px solid #e5d5bc;overflow:hidden;">
        <tr>
          <td style="background:#2b1a12;padding:22px 28px;color:#f7f1e8;">
            <div style="font-size:11px;letter-spacing:2px;color:#c9a15b;text-transform:uppercase;font-family:Arial,sans-serif;">DRIVE YOUR DREAMS · LUCKNOW</div>
            <h1 style="margin:8px 0 0;font-size:22px;font-weight:600;color:#ffffff;">${escapeHtml(title)}</h1>
          </td>
        </tr>
        <tr>
          <td style="padding:24px 28px;font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#2b1a12;">
            ${bodyHtml}
          </td>
        </tr>
        <tr>
          <td style="padding:16px 28px;background:#faf6f0;border-top:1px solid #eee2d0;font-family:Arial,sans-serif;font-size:12px;color:#6e5849;">
            Drive Your Dreams · Luxury Car Rentals, Lucknow, Uttar Pradesh · Concierge: +91 6390000439
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export const emailTemplates = {
  passwordReset({ name, code }) {
    const subject = "Your Drive Your Dreams Password Reset Code";
    const text = `Hello ${name || "Guest"},\n\nYour 6-digit password reset code is: ${code}\nThis code expires in 15 minutes. If you did not request this, please ignore this email.\n\n— Drive Your Dreams, Lucknow`;
    const html = wrapHtml({
      title: "Password Reset Code",
      preheader: `Your 6-digit reset code is ${code}`,
      bodyHtml: `<p>Hello ${escapeHtml(name || "Guest")},</p>
        <p>Use the 6-digit verification code below to reset your Drive Your Dreams password:</p>
        <div style="margin:18px 0;padding:14px 20px;background:#faf6f0;border:1px dashed #c9a15b;border-radius:10px;text-align:center;font-size:28px;letter-spacing:6px;font-weight:700;color:#2b1a12;">${escapeHtml(code)}</div>
        <p style="color:#6e5849;font-size:13px;">This code expires in 15 minutes. If you did not request a reset, you can safely ignore this message.</p>`,
    });
    return { subject, html, text };
  },

  welcomeRegistration({ name }) {
    const subject = "Welcome to Drive Your Dreams, Lucknow";
    const text = `Welcome ${name}!\n\nYour Drive Your Dreams account is ready. You can reserve luxury vehicles, track bookings, and manage your trips anytime.\n\n— Drive Your Dreams Concierge (+91 6390000439)`;
    const html = wrapHtml({
      title: "Welcome to Drive Your Dreams",
      bodyHtml: `<p>Dear ${escapeHtml(name)},</p>
        <p>Welcome to <strong>Drive Your Dreams</strong>. Your account is active and ready for seamless luxury car reservations across Lucknow and outstation routes.</p>
        <p>Need assistance? Reach our 24/7 Lucknow travel desk at <strong>+91 6390000439</strong>.</p>`,
    });
    return { subject, html, text };
  },

  bookingConfirmation({ booking }) {
    const subject = `Booking ${booking.booking_reference} — ${booking.vehicle_name}`;
    const amount = formatInr(booking.total_rental_payable ?? booking.estimated_rental);
    const text = `Hello ${booking.customer_name},\n\nYour booking ${booking.booking_reference} for ${booking.vehicle_name} is recorded.\nDates: ${booking.pickup_date} to ${booking.return_date}\nPickup: ${booking.pickup_location}\nDrop: ${booking.drop_location}\nTotal Payable: ${amount}\nPayment Status: ${booking.payment_status}\n\n— Drive Your Dreams, Lucknow`;
    const html = wrapHtml({
      title: `Booking ${booking.booking_reference}`,
      bodyHtml: `<p>Dear ${escapeHtml(booking.customer_name)},</p>
        <p>Your reservation details with Drive Your Dreams are below:</p>
        <table width="100%" cellspacing="0" cellpadding="6" style="border-collapse:collapse;margin:14px 0;background:#faf6f0;border-radius:8px;">
          <tr><td><strong>Reference</strong></td><td>${escapeHtml(booking.booking_reference)}</td></tr>
          <tr><td><strong>Vehicle</strong></td><td>${escapeHtml(booking.vehicle_name)}</td></tr>
          <tr><td><strong>Schedule</strong></td><td>${escapeHtml(String(booking.pickup_date).slice(0, 10))} to ${escapeHtml(String(booking.return_date).slice(0, 10))}</td></tr>
          <tr><td><strong>Pickup</strong></td><td>${escapeHtml(booking.pickup_location)}</td></tr>
          <tr><td><strong>Drop</strong></td><td>${escapeHtml(booking.drop_location)}</td></tr>
          <tr><td><strong>Total Payable</strong></td><td><strong>${escapeHtml(amount)}</strong></td></tr>
          <tr><td><strong>Payment Status</strong></td><td>${escapeHtml(booking.payment_status)}</td></tr>
        </table>`,
    });
    return { subject, html, text };
  },

  onlinePaymentReceipt({ booking, paymentId, amountPaise }) {
    const subject = `Payment Receipt — ${booking.booking_reference}`;
    const amount = formatInr((amountPaise || 0) / 100);
    const text = `Hello ${booking.customer_name},\n\nWe have received your online payment of ${amount} for booking ${booking.booking_reference} (${booking.vehicle_name}).\nPayment ID: ${paymentId}\n\n— Drive Your Dreams, Lucknow`;
    const html = wrapHtml({
      title: "Online Payment Receipt",
      bodyHtml: `<p>Dear ${escapeHtml(booking.customer_name)},</p>
        <p>Thank you! Your online payment has been verified and captured.</p>
        <p><strong>Booking Reference:</strong> ${escapeHtml(booking.booking_reference)}<br/>
        <strong>Vehicle:</strong> ${escapeHtml(booking.vehicle_name)}<br/>
        <strong>Amount Paid:</strong> ${escapeHtml(amount)}<br/>
        <strong>Transaction ID:</strong> ${escapeHtml(paymentId)}</p>`,
    });
    return { subject, html, text };
  },

  bookingCancellation({ booking, reason }) {
    const subject = `Booking Cancelled — ${booking.booking_reference}`;
    const text = `Hello ${booking.customer_name},\n\nYour booking ${booking.booking_reference} (${booking.vehicle_name}) has been cancelled and the reserved dates have been released.${reason ? `\nNote: ${reason}` : ""}\n\n— Drive Your Dreams, Lucknow`;
    const html = wrapHtml({
      title: `Booking Cancelled (${booking.booking_reference})`,
      bodyHtml: `<p>Dear ${escapeHtml(booking.customer_name)},</p>
        <p>Your booking <strong>${escapeHtml(booking.booking_reference)}</strong> for <strong>${escapeHtml(booking.vehicle_name)}</strong> has been cancelled and the dates have been released.</p>
        ${reason ? `<p><strong>Note:</strong> ${escapeHtml(reason)}</p>` : ""}`,
    });
    return { subject, html, text };
  },

  refundUpdate({ booking, status, refundId, amountPaise }) {
    const subject = `Refund Update (${status}) — ${booking.booking_reference}`;
    const amount = formatInr((amountPaise || 0) / 100);
    const text = `Hello ${booking.customer_name},\n\nRefund status for booking ${booking.booking_reference}: ${status}.\nAmount: ${amount}${refundId ? `\nRefund ID: ${refundId}` : ""}\n\n— Drive Your Dreams, Lucknow`;
    const html = wrapHtml({
      title: "Refund Status Update",
      bodyHtml: `<p>Dear ${escapeHtml(booking.customer_name)},</p>
        <p>Your refund for booking <strong>${escapeHtml(booking.booking_reference)}</strong> is currently marked <strong>${escapeHtml(status)}</strong>.</p>
        <p><strong>Amount:</strong> ${escapeHtml(amount)}${refundId ? `<br/><strong>Refund Reference:</strong> ${escapeHtml(refundId)}` : ""}</p>`,
    });
    return { subject, html, text };
  },

  vendorApplicationReceived({ vendor }) {
    const subject = "Vendor Partner Application Received — Drive Your Dreams";
    const text = `Hello ${vendor.owner_name},\n\nWe have received your fleet partner application for ${vendor.business_name}. Our Lucknow team will review it shortly.\n\n— Drive Your Dreams`;
    const html = wrapHtml({
      title: "Partner Application Received",
      bodyHtml: `<p>Dear ${escapeHtml(vendor.owner_name)},</p>
        <p>Thank you for applying to partner with Drive Your Dreams as <strong>${escapeHtml(vendor.business_name)}</strong>. Our operations desk is reviewing your application.</p>`,
    });
    return { subject, html, text };
  },

  vendorStatusDecision({ vendor }) {
    const subject = `Partner Application Update (${vendor.status}) — ${vendor.business_name}`;
    const text = `Hello ${vendor.owner_name},\n\nYour partner account (${vendor.business_name}) status is now: ${vendor.status}.${vendor.rejection_reason ? `\nNote: ${vendor.rejection_reason}` : ""}\n\n— Drive Your Dreams`;
    const html = wrapHtml({
      title: `Partner Status: ${vendor.status}`,
      bodyHtml: `<p>Dear ${escapeHtml(vendor.owner_name)},</p>
        <p>Your Drive Your Dreams vendor account <strong>${escapeHtml(vendor.business_name)}</strong> has been updated to <strong>${escapeHtml(vendor.status)}</strong>.</p>
        ${vendor.rejection_reason ? `<p><strong>Admin Note:</strong> ${escapeHtml(vendor.rejection_reason)}</p>` : ""}`,
    });
    return { subject, html, text };
  },

  vehicleApprovalDecision({ vendor, vehicle }) {
    const subject = `Vehicle ${vehicle.approval_status}: ${vehicle.name}`;
    const text = `Hello ${vendor.owner_name},\n\nYour submitted vehicle ${vehicle.name} has been marked "${vehicle.approval_status}".${vehicle.approval_notes ? `\nNote: ${vehicle.approval_notes}` : ""}\n\n— Drive Your Dreams`;
    const html = wrapHtml({
      title: `Vehicle Review: ${vehicle.name}`,
      bodyHtml: `<p>Dear ${escapeHtml(vendor.owner_name)},</p>
        <p>Your vehicle <strong>${escapeHtml(vehicle.name)}</strong> has been reviewed and marked <strong>${escapeHtml(vehicle.approval_status)}</strong>.</p>
        ${vehicle.approval_notes ? `<p><strong>Admin Note:</strong> ${escapeHtml(vehicle.approval_notes)}</p>` : ""}`,
    });
    return { subject, html, text };
  },

  vendorPayoutSettled({ vendor, payout }) {
    const subject = `Payout Settlement Recorded — ${formatInr(payout.amount)}`;
    const text = `Hello ${vendor.owner_name},\n\nA payout of ${formatInr(payout.amount)} (${payout.status}) has been recorded for ${vendor.business_name}.${payout.transaction_reference ? `\nReference / UTR: ${payout.transaction_reference}` : ""}\n\n— Drive Your Dreams Finance`;
    const html = wrapHtml({
      title: "Vendor Payout Settlement",
      bodyHtml: `<p>Dear ${escapeHtml(vendor.owner_name)},</p>
        <p>A settlement of <strong>${escapeHtml(formatInr(payout.amount))}</strong> (${escapeHtml(payout.status)}) has been recorded for <strong>${escapeHtml(vendor.business_name)}</strong>.</p>
        ${payout.transaction_reference ? `<p><strong>UTR / Reference:</strong> ${escapeHtml(payout.transaction_reference)}</p>` : ""}`,
    });
    return { subject, html, text };
  },

  adminAlert({ headline, summaryLines }) {
    const subject = `[DYD Admin] ${headline}`;
    const text = `${headline}\n\n${summaryLines.join("\n")}`;
    const html = wrapHtml({
      title: headline,
      bodyHtml: `<ul style="padding-left:18px;">${summaryLines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>`,
    });
    return { subject, html, text };
  },
};

/**
 * Sends a transactional email via Resend REST API using native fetch.
 * Gracefully returns { status: "skipped" } if credentials are not configured.
 */
export async function sendResendEmail({ to, subject, html, text }) {
  const cfg = getEmailConfig();
  if (!to || !String(to).includes("@")) {
    return { status: "skipped", error: "Missing or invalid recipient email." };
  }
  if (!cfg.enabled) {
    return {
      status: "skipped",
      error: "Email provider not configured (RESEND_API_KEY or EMAIL_FROM missing).",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(RESEND_API_URL, {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: cfg.from,
        to: [String(to).trim()],
        subject,
        html,
        text,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        status: "failed",
        error: data?.message || `Resend HTTP ${res.status}`,
      };
    }
    return {
      status: "sent",
      providerMessageId: data?.id || null,
      error: null,
    };
  } catch (err) {
    return {
      status: "failed",
      error: err?.message || "Email transport error",
    };
  } finally {
    clearTimeout(timer);
  }
}
