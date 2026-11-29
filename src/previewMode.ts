/// <reference types="vite/client" />
import type { AuthUser } from "./auth";

/**
 * Local development-only frontend preview mode.
 *
 * Security guarantees:
 * - Strictly requires Vite dev server (`import.meta.env.DEV === true`) AND explicit
 *   `VITE_PREVIEW_MODE=true`.
 * - In production builds (`vite build`), `import.meta.env.DEV` is statically `false`,
 *   so preview mode can NEVER activate in production.
 * - Never grants admin access or exposes private user data.
 */
export const IS_FRONTEND_PREVIEW_MODE: boolean =
  Boolean(import.meta.env.DEV) &&
  String(import.meta.env.VITE_PREVIEW_MODE || "")
    .trim()
    .toLowerCase() === "true";

export const PREVIEW_CUSTOMER_USER: AuthUser = {
  id: "preview-customer-local",
  fullName: "Preview Guest",
  email: "preview@example.local",
  phone: "+91 90000 00000",
  role: "customer",
  kycVerified: true,
  city: "Lucknow",
  state: "Uttar Pradesh",
  createdAt: "2026-01-15T10:00:00.000Z",
};

export const PREVIEW_CUSTOMER_BOOKINGS = [
  {
    id: "preview-bk-1",
    booking_reference: "DYD-PREV-101",
    vehicle_slug: "bmw-520d",
    vehicle_name: "BMW 520d F10",
    pickup_location: "CCS International Airport (Amausi)",
    drop_location: "Gomti Nagar, Lucknow",
    pickup_address: "Terminal 3 Arrival Gate, Amausi Airport",
    drop_address: "Vibhuti Khand, Gomti Nagar",
    pickup_date: "2026-12-05",
    return_date: "2026-12-07",
    pickup_time: "10:00 AM",
    return_time: "10:00 AM",
    rental_days: 2,
    included_km: 400,
    extra_km_rate: 45,
    total_rental_payable: 51998,
    estimated_rental: 51998,
    security_deposit_note: "To be discussed manually",
    whatsapp_message: "https://wa.me/916390000439",
    status: "confirmed",
    payment_status: "partially_paid",
    total_paid: 20000,
    total_refunded: 0,
    net_paid: 20000,
    balance_due: 31998,
    created_at: "2026-11-20T09:30:00.000Z",
  },
  {
    id: "preview-bk-2",
    booking_reference: "DYD-PREV-102",
    vehicle_slug: "mahindra-thar-roxx",
    vehicle_name: "Mahindra Thar ROXX AX7 L (4x4)",
    pickup_location: "Hazratganj, Lucknow",
    drop_location: "Same as Pickup Location",
    pickup_address: "MG Marg, Hazratganj",
    drop_address: "MG Marg, Hazratganj",
    pickup_date: "2026-12-14",
    return_date: "2026-12-16",
    pickup_time: "09:00 AM",
    return_time: "09:00 AM",
    rental_days: 2,
    included_km: 440,
    extra_km_rate: 25,
    total_rental_payable: 13000,
    estimated_rental: 13000,
    security_deposit_note: "To be discussed manually",
    whatsapp_message: "https://wa.me/916390000439",
    status: "confirmed",
    payment_status: "pending",
    total_paid: 0,
    total_refunded: 0,
    net_paid: 0,
    balance_due: 13000,
    created_at: "2026-11-22T14:15:00.000Z",
  },
];

export function getPreviewPaymentHistory(bookingReference: string) {
  const found =
    PREVIEW_CUSTOMER_BOOKINGS.find(
      (b) => b.booking_reference.toUpperCase() === bookingReference.toUpperCase()
    ) || PREVIEW_CUSTOMER_BOOKINGS[0];

  const records =
    found.booking_reference === "DYD-PREV-101"
      ? [
          {
            id: "preview-pay-1",
            entry_type: "payment" as const,
            amount: 20000,
            payment_method: "upi",
            payment_date: "2026-11-21",
            reference_number: "PREVIEW-UPI-2048",
            recorded_by_role: "vendor",
            created_at: "2026-11-21T11:00:00.000Z",
          },
        ]
      : [];

  return {
    summary: {
      booking_id: found.id,
      booking_reference: found.booking_reference,
      booking_status: found.status,
      payment_status: found.payment_status,
      total_rental_payable: found.total_rental_payable,
      total_paid: found.total_paid,
      total_refunded: found.total_refunded,
      net_paid: found.net_paid,
      balance_due: found.balance_due,
    },
    records,
  };
}
