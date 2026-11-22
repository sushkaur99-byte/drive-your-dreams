declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, handler: (resp: Record<string, unknown>) => void) => void;
    };
  }
}

let razorpayScriptPromise: Promise<boolean> | null = null;

function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  if (!razorpayScriptPromise) {
    razorpayScriptPromise = new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.async = true;
      script.onload = () => resolve(Boolean(window.Razorpay));
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  }
  return razorpayScriptPromise;
}

export async function fetchPaymentCapabilities(): Promise<{
  razorpayEnabled: boolean;
  keyId: string | null;
}> {
  try {
    const res = await fetch("/api/payments/config", { credentials: "include" });
    if (!res.ok) return { razorpayEnabled: false, keyId: null };
    const data = await res.json().catch(() => null);
    return {
      razorpayEnabled: Boolean(data?.razorpayEnabled),
      keyId: data?.keyId || null,
    };
  } catch {
    return { razorpayEnabled: false, keyId: null };
  }
}

export type RazorpayCheckoutResult = {
  ok: boolean;
  status: "paid" | "cancelled" | "failed" | "unavailable";
  message: string;
  booking?: Record<string, unknown>;
};

export async function launchRazorpayBookingPayment(params: {
  bookingReference: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  vehicleName?: string;
}): Promise<RazorpayCheckoutResult> {
  try {
    const orderRes = await fetch("/api/payments/razorpay/create-order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        bookingReference: params.bookingReference,
        customerEmail: params.customerEmail,
      }),
    });
    const orderData = await orderRes.json().catch(() => null);
    if (!orderRes.ok || !orderData?.orderId || !orderData?.keyId) {
      return {
        ok: false,
        status: orderData?.code === "GATEWAY_NOT_CONFIGURED" ? "unavailable" : "failed",
        message: orderData?.error || "Unable to initialize online payment right now.",
      };
    }

    const loaded = await loadRazorpayCheckoutScript();
    if (!loaded || !window.Razorpay) {
      return {
        ok: false,
        status: "unavailable",
        message: "Unable to load Razorpay Checkout script. Please check your connection or pay offline.",
      };
    }

    return await new Promise<RazorpayCheckoutResult>((resolve) => {
      let settled = false;
      const finish = (res: RazorpayCheckoutResult) => {
        if (!settled) {
          settled = true;
          resolve(res);
        }
      };

      const rzp = new window.Razorpay!({
        key: orderData.keyId,
        amount: orderData.amountPaise,
        currency: orderData.currency || "INR",
        name: "Drive Your Dreams",
        description: `Booking ${params.bookingReference}${params.vehicleName ? ` · ${params.vehicleName}` : ""}`,
        order_id: orderData.orderId,
        prefill: {
          name: params.customerName || "",
          email: params.customerEmail || "",
          contact: params.customerPhone || "",
        },
        theme: { color: "#2B1A12" },
        modal: {
          ondismiss: () => {
            finish({
              ok: false,
              status: "cancelled",
              message: "Payment window closed before completion. You can retry anytime or pay offline at handover.",
            });
          },
        },
        handler: async (response: Record<string, unknown>) => {
          try {
            const verifyRes = await fetch("/api/payments/razorpay/verify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({
                bookingReference: params.bookingReference,
                customerEmail: params.customerEmail,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              }),
            });
            const verifyData = await verifyRes.json().catch(() => null);
            if (!verifyRes.ok || !verifyData?.success) {
              finish({
                ok: false,
                status: "failed",
                message: verifyData?.error || "Payment verification failed. Contact concierge with your payment ID.",
              });
              return;
            }
            finish({
              ok: true,
              status: "paid",
              message: verifyData.message || "Online payment verified and booking confirmed!",
              booking: verifyData.booking,
            });
          } catch {
            finish({
              ok: false,
              status: "failed",
              message: "Could not verify payment with server. If debited, our webhook will auto-confirm shortly.",
            });
          }
        },
      });

      rzp.on("payment.failed", (resp: Record<string, unknown>) => {
        const errObj = (resp?.error as Record<string, unknown>) || {};
        finish({
          ok: false,
          status: "failed",
          message: String(errObj.description || "Payment failed. Please try another method or pay offline."),
        });
      });

      rzp.open();
    });
  } catch {
    return {
      ok: false,
      status: "failed",
      message: "Unexpected error starting online payment.",
    };
  }
}
