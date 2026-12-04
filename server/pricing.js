import crypto from "crypto";

export const ACTIVE_BOOKING_STATUSES = ["enquiry", "pending", "confirmed", "active"];
export const STANDARD_GST_RATE_PERCENT = 18;

export function getDefaultPricingConfig() {
  const num = (key, fallback) => {
    const raw = process.env[key];
    if (raw === undefined || raw === "") return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
  };

  return {
    id: "default",
    currency: process.env.DYD_CURRENCY || "INR",
    tax_label: process.env.DYD_TAX_LABEL || "GST",
    tax_rate_percent: num("DYD_TAX_RATE_PERCENT", STANDARD_GST_RATE_PERCENT),
    airport_pickup_fee: num("DYD_AIRPORT_PICKUP_FEE", 0),
    outstation_drop_fee: num("DYD_OUTSTATION_DROP_FEE", 0),
    grace_period_hours: num("DYD_GRACE_PERIOD_HOURS", 2),
    buffer_hours_between_bookings: num("DYD_BUFFER_HOURS", 2),
    min_booking_hours: num("DYD_MIN_BOOKING_HOURS", 4),
    max_booking_days: num("DYD_MAX_BOOKING_DAYS", 90),
  };
}

/**
 * Parses 12-hour ("10:00 AM", "06:30 PM") or 24-hour ("10:00", "18:30:00") time strings.
 */
export function parseTimeString(raw) {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim().toUpperCase();

  // 12-hour format: HH:MM AM/PM
  const match12 = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/);
  if (match12) {
    let hours = Number(match12[1]);
    const minutes = Number(match12[2]);
    const meridiem = match12[4];
    if (hours < 1 || hours > 12 || minutes < 0 || minutes > 59) return null;
    if (meridiem === "AM") {
      hours = hours === 12 ? 0 : hours;
    } else {
      hours = hours === 12 ? 12 : hours + 12;
    }
    return formatTimeParts(hours, minutes);
  }

  // 24-hour format: HH:MM or HH:MM:SS
  const match24 = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (match24) {
    const hours = Number(match24[1]);
    const minutes = Number(match24[2]);
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
    return formatTimeParts(hours, minutes);
  }

  return null;
}

function formatTimeParts(hours, minutes) {
  const hh = String(hours).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  const period = hours >= 12 ? "PM" : "AM";
  const displayHour = hours % 12 === 0 ? 12 : hours % 12;
  return {
    hours,
    minutes,
    sqlTime: `${hh}:${mm}:00`,
    displayTime: `${String(displayHour).padStart(2, "0")}:${mm} ${period}`,
  };
}

/**
 * Parses and validates pickup/return date & time in IST (+05:30, Lucknow local time).
 */
export function parseBookingWindow(
  { pickupDate, pickupTime = "10:00 AM", returnDate, returnTime = "10:00 AM" },
  config = getDefaultPricingConfig(),
  { allowPast = false } = {}
) {
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!pickupDate || !dateRegex.test(String(pickupDate))) {
    return { valid: false, error: "Please select a valid pickup date (YYYY-MM-DD)." };
  }
  if (!returnDate || !dateRegex.test(String(returnDate))) {
    return { valid: false, error: "Please select a valid return date (YYYY-MM-DD)." };
  }

  const parsedPickupTime = parseTimeString(String(pickupTime));
  const parsedReturnTime = parseTimeString(String(returnTime));
  if (!parsedPickupTime) {
    return { valid: false, error: "Please select a valid pickup time." };
  }
  if (!parsedReturnTime) {
    return { valid: false, error: "Please select a valid return time." };
  }

  // Lucknow operates in Asia/Kolkata (IST, UTC+05:30)
  const pickupIso = `${pickupDate}T${parsedPickupTime.sqlTime}+05:30`;
  const returnIso = `${returnDate}T${parsedReturnTime.sqlTime}+05:30`;
  const pickupAt = new Date(pickupIso);
  const returnAt = new Date(returnIso);

  if (Number.isNaN(pickupAt.getTime()) || Number.isNaN(returnAt.getTime())) {
    return { valid: false, error: "Invalid pickup or return date/time combination." };
  }

  // Verify calendar date didn't roll over (e.g. Feb 30 -> Mar 2)
  const checkDate = (isoDate, parsedDate) => {
    // Compare in IST (+05:30)
    const istMs = parsedDate.getTime() + 5.5 * 60 * 60 * 1000;
    const istDate = new Date(istMs).toISOString().slice(0, 10);
    return istDate === isoDate;
  };
  if (!checkDate(pickupDate, pickupAt) || !checkDate(returnDate, returnAt)) {
    return { valid: false, error: "Selected calendar date does not exist." };
  }

  const nowToleranceMs = Date.now() - 15 * 60 * 1000; // 15-minute grace for form submission
  if (!allowPast && pickupAt.getTime() < nowToleranceMs) {
    return { valid: false, error: "Pickup date and time cannot be in the past." };
  }

  const diffMs = returnAt.getTime() - pickupAt.getTime();
  if (diffMs <= 0) {
    return { valid: false, error: "Return date and time must be after pickup date and time." };
  }

  const totalHours = diffMs / (1000 * 60 * 60);
  const minHours = Number(config.min_booking_hours) || 4;
  const maxDays = Number(config.max_booking_days) || 90;

  if (totalHours < minHours) {
    return {
      valid: false,
      error: `Minimum rental duration is ${minHours} hours.`,
    };
  }

  if (totalHours > maxDays * 24) {
    return {
      valid: false,
      error: `Maximum online booking duration is ${maxDays} days. Please contact concierge for longer monthly plans.`,
    };
  }

  // Compute billable days: each 24-hour block = 1 day, with configurable grace period
  const graceHours = Number(config.grace_period_hours) ?? 2;
  let rentalDays = 1;
  if (totalHours > 24) {
    const fullDays = Math.floor(totalHours / 24);
    const remainderHours = totalHours - fullDays * 24;
    rentalDays = remainderHours > graceHours ? fullDays + 1 : Math.max(1, fullDays);
  }

  return {
    valid: true,
    pickupDate,
    returnDate,
    pickupTime: parsedPickupTime.displayTime,
    returnTime: parsedReturnTime.displayTime,
    pickupSqlTime: parsedPickupTime.sqlTime,
    returnSqlTime: parsedReturnTime.sqlTime,
    pickupAt: pickupAt.toISOString(),
    returnAt: returnAt.toISOString(),
    totalHours: Math.round(totalHours * 10) / 10,
    rentalDays,
  };
}

/**
 * Checks if two intervals overlap, accounting for turnaround buffer hours.
 */
export function intervalsOverlap(startA, endA, startB, endB, bufferHours = 0) {
  const bufferMs = Math.max(0, Number(bufferHours) || 0) * 60 * 60 * 1000;
  const aStart = new Date(startA).getTime() - bufferMs;
  const aEnd = new Date(endA).getTime() + bufferMs;
  const bStart = new Date(startB).getTime();
  const bEnd = new Date(endB).getTime();
  return aStart < bEnd && aEnd > bStart;
}

/**
 * Authoritative server-side pricing engine using real DB vehicle & config values.
 * Clearly separates rental charges from refundable security deposit.
 */
export function calculateBookingPricing({
  vehicle,
  window,
  pickupLocation = "",
  dropLocation = "",
  config = getDefaultPricingConfig(),
}) {
  const dailyPrice = Number(vehicle.daily_price ?? vehicle.dailyPrice);
  const kmPerDay = Number(vehicle.km_per_day ?? vehicle.kmPerDay ?? 200);
  const extraKmRate = Number(vehicle.extra_km_rate ?? vehicle.extraKm ?? 20);
  const rentalDays = window.rentalDays;

  const baseRental = Math.round(dailyPrice * rentalDays * 100) / 100;
  const includedKmTotal = Math.round(kmPerDay * rentalDays);

  // Additional charges (only applied when configured > 0 in pricing_config)
  const additionalChargesItems = [];
  const airportFee = Number(config.airport_pickup_fee) || 0;
  const outstationFee = Number(config.outstation_drop_fee) || 0;

  if (airportFee > 0 && /airport|amausi/i.test(String(pickupLocation))) {
    additionalChargesItems.push({
      code: "airport_pickup_fee",
      label: "Airport Curbside Handover Fee",
      amount: airportFee,
    });
  }

  if (outstationFee > 0 && /outstation|ayodhya|varanasi|agra|kanpur|delhi/i.test(String(dropLocation))) {
    additionalChargesItems.push({
      code: "outstation_drop_fee",
      label: "Outstation Drop Fee",
      amount: outstationFee,
    });
  }

  const additionalChargesTotal =
    Math.round(additionalChargesItems.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;

  const subtotalBeforeTax = Math.round((baseRental + additionalChargesTotal) * 100) / 100;
  const rawTaxRate = Number(config.tax_rate_percent);
  const taxRatePercent =
    Number.isFinite(rawTaxRate) && rawTaxRate > 0 ? rawTaxRate : STANDARD_GST_RATE_PERCENT;
  const taxLabel = config.tax_label || "GST";
  const taxAmount = Math.round((subtotalBeforeTax * taxRatePercent) / 100);
  const totalRentalPayable = Math.round((subtotalBeforeTax + taxAmount) * 100) / 100;

  // Refundable security deposit — explicitly separated from rental charges
  const numericDeposit =
    vehicle.security_deposit !== undefined && vehicle.security_deposit !== null && vehicle.security_deposit !== ""
      ? Number(vehicle.security_deposit)
      : null;
  const depositNote = vehicle.deposit_note || vehicle.deposit || "To be discussed manually";

  return {
    currency: config.currency || "INR",
    rentalDays,
    totalHours: window.totalHours,
    dailyPrice,
    baseRental,
    includedKmPerDay: kmPerDay,
    includedKmTotal,
    extraKmRate,
    additionalCharges: additionalChargesItems,
    additionalChargesTotal,
    subtotalBeforeTax,
    taxLabel,
    taxRatePercent,
    taxAmount,
    totalRentalPayable,
    refundableSecurityDeposit: {
      amount: Number.isFinite(numericDeposit) ? numericDeposit : null,
      note: depositNote,
      isRefundable: true,
    },
  };
}

/**
 * Strict server-side customer contact validation.
 */
export function validateCustomerDetails({ customerName, customerEmail, customerPhone }) {
  const name = String(customerName || "").trim();
  const email = String(customerEmail || "").trim().toLowerCase();
  const phone = String(customerPhone || "").trim();

  if (name.length < 2 || name.length > 100) {
    return { valid: false, error: "Please enter a valid full name (2–100 characters)." };
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!emailRegex.test(email) || email.length > 255) {
    return { valid: false, error: "Please enter a valid email address." };
  }

  const digitsOnly = phone.replace(/\D/g, "");
  if (digitsOnly.length < 10 || digitsOnly.length > 15) {
    return { valid: false, error: "Please enter a valid phone number (10–15 digits)." };
  }

  return { valid: true, name, email, phone };
}

export const DOORSTEP_LOCATION_VALUE = "Doorstep Delivery (Hotel / Residence)";
export const SAME_AS_PICKUP_VALUE = "Same as Pickup Location";

export function isDoorstepLocation(location = "") {
  const normalized = String(location || "").trim().toLowerCase();
  return normalized === DOORSTEP_LOCATION_VALUE.toLowerCase() || normalized.includes("doorstep delivery");
}

function parseOptionalCoordinate(value, min, max, label) {
  if (value === undefined || value === null || value === "") {
    return { valid: true, value: null };
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    return { valid: false, error: `Invalid ${label} coordinate.` };
  }
  return { valid: true, value: Math.round(num * 1e6) / 1e6 };
}

function validateDoorstepAddressText(raw, kind) {
  const cleaned = String(raw || "").replace(/\s+/g, " ").trim();
  if (cleaned.length < 10) {
    return {
      valid: false,
      error: `Please enter a complete ${kind} doorstep address (house/building, street, locality, city, and PIN code).`,
    };
  }
  if (cleaned.length > 500) {
    return {
      valid: false,
      error: `${kind === "pickup" ? "Pickup" : "Drop"} doorstep address must be 500 characters or fewer.`,
    };
  }
  if (!/[A-Za-z0-9]/.test(cleaned)) {
    return {
      valid: false,
      error: `Please enter a valid ${kind} doorstep address.`,
    };
  }
  return { valid: true, address: cleaned };
}

/**
 * Authoritative server-side location & doorstep address validation.
 * Correctly resolves "Same as Pickup Location" (including copying doorstep address & coordinates).
 */
export function validateBookingLocations({
  pickupLocation,
  dropLocation,
  pickupAddress,
  dropAddress,
  pickupLatitude,
  pickupLongitude,
  dropLatitude,
  dropLongitude,
}) {
  const cleanPickupLocation = String(pickupLocation || "").trim();
  const rawDropLocation = String(dropLocation || "").trim();

  if (cleanPickupLocation.length < 2 || cleanPickupLocation.length > 255) {
    return { valid: false, error: "Please select a valid pickup location." };
  }

  const pickupIsDoorstep = isDoorstepLocation(cleanPickupLocation);
  let resolvedPickupAddress = null;
  let resolvedPickupLat = null;
  let resolvedPickupLng = null;

  if (pickupIsDoorstep) {
    const addrCheck = validateDoorstepAddressText(pickupAddress, "pickup");
    if (!addrCheck.valid) return addrCheck;
    resolvedPickupAddress = addrCheck.address;

    const latCheck = parseOptionalCoordinate(pickupLatitude, -90, 90, "pickup latitude");
    if (!latCheck.valid) return latCheck;
    const lngCheck = parseOptionalCoordinate(pickupLongitude, -180, 180, "pickup longitude");
    if (!lngCheck.valid) return lngCheck;
    resolvedPickupLat = latCheck.value;
    resolvedPickupLng = lngCheck.value;
  }

  const isSameAsPickup =
    !rawDropLocation || rawDropLocation.toLowerCase() === SAME_AS_PICKUP_VALUE.toLowerCase();

  let cleanDropLocation = cleanPickupLocation;
  let resolvedDropAddress = null;
  let resolvedDropLat = null;
  let resolvedDropLng = null;

  if (isSameAsPickup) {
    cleanDropLocation = cleanPickupLocation;
    resolvedDropAddress = resolvedPickupAddress;
    resolvedDropLat = resolvedPickupLat;
    resolvedDropLng = resolvedPickupLng;
  } else {
    if (rawDropLocation.length < 2 || rawDropLocation.length > 255) {
      return { valid: false, error: "Please select a valid drop location." };
    }
    cleanDropLocation = rawDropLocation;
    if (isDoorstepLocation(cleanDropLocation)) {
      const addrCheck = validateDoorstepAddressText(dropAddress, "drop");
      if (!addrCheck.valid) return addrCheck;
      resolvedDropAddress = addrCheck.address;

      const latCheck = parseOptionalCoordinate(dropLatitude, -90, 90, "drop latitude");
      if (!latCheck.valid) return latCheck;
      const lngCheck = parseOptionalCoordinate(dropLongitude, -180, 180, "drop longitude");
      if (!lngCheck.valid) return lngCheck;
      resolvedDropLat = latCheck.value;
      resolvedDropLng = lngCheck.value;
    }
  }

  return {
    valid: true,
    pickupLocation: cleanPickupLocation,
    dropLocation: cleanDropLocation,
    pickupAddress: resolvedPickupAddress,
    dropAddress: resolvedDropAddress,
    pickupLatitude: resolvedPickupLat,
    pickupLongitude: resolvedPickupLng,
    dropLatitude: resolvedDropLat,
    dropLongitude: resolvedDropLng,
  };
}

/**
 * Generates a collision-resistant booking reference: DYD-YYYYMMDD-XXXXXX
 */
export function generateBookingReference() {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const ymd = ist.toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `DYD-${ymd}-${suffix}`;
}
