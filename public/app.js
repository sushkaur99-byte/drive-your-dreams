// ============================================================================
// DRIVE YOUR DREAMS (DYD) - Frontend Application
// ============================================================================

const API_BASE = "";
const WHATSAPP_NUMBER = "916390000439";

// ---- DOM Helpers ----
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

// ---- Mobile Menu ----
const menuToggle = $("#menu-toggle");
const menuClose = $("#menu-close");
const mobileMenu = $("#mobile-menu");
const mainNavLinks = $$(".nav-link, .mobile-nav-link");

function openMenu() {
  mobileMenu.style.display = "flex";
  document.body.style.overflow = "hidden";
}

function closeMenu() {
  mobileMenu.style.display = "none";
  document.body.style.overflow = "";
}

if (menuToggle) menuToggle.addEventListener("click", openMenu);
if (menuClose) menuClose.addEventListener("click", closeMenu);

// Close mobile menu when clicking a link
mainNavLinks.forEach((link) => {
  link.addEventListener("click", () => {
    closeMenu();
    const target = link.getAttribute("href");
    if (target && target.startsWith("#")) {
      const el = document.querySelector(target);
      if (el) el.scrollIntoView({ behavior: "smooth" });
    }
  });
});

// Header scroll effect
// ---- Format INR ----
function formatINR(amount) {
  return `â‚¹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(amount)}`;
}

// ---- Fetch & Render Vehicles ----
async function fetchVehicles() {
  try {
    const res = await fetch(`${API_BASE}/api/vehicles?featured=true`);
    const data = await res.json();
    renderVehicles(data.vehicles || []);
    populateVehicleSelect(data.vehicles || []);
  } catch (err) {
    console.error("Failed to fetch vehicles", err);
    document.getElementById("vehicle-grid").innerHTML =
      '<p style="text-align:center;color:var(--color-text-muted);">Unable to load fleet. Please try again later.</p>';
  }
}

function renderVehicles(vehicles) {
  const grid = document.getElementById("vehicle-grid");
  grid.innerHTML = vehicles.map((v) => `
    <div class="vehicle-card">
      <div class="vehicle-image">
        <div class="vehicle-image-placeholder">${v.name}</div>
      </div>
      <div class="vehicle-info">
        <div class="vehicle-category">${v.category}</div>
        <div class="vehicle-name">${v.name}</div>
        <div class="vehicle-meta">
          <span>${v.year}</span>
          <span>${v.fuel} &bull; ${v.transmission}</span>
          <span>${v.seats} Seats</span>
        </div>
      </div>
    </div>
  `).join("");
}
// ---- Select Vehicle ----
window.selectVehicle = (name) => {
  const select = document.getElementById("vehicle-select");
  select.value = name;
  const option = select.options[select.selectedIndex];
  if (option) {
    const price = parseFloat(option.getAttribute("data-price")) || 0;
    const km = parseFloat(option.getAttribute("data-km")) || 200;
    const extra = parseFloat(option.getAttribute("data-extra")) || 20;
    document.getElementById("calc-daily-rate").value = price;
    document.getElementById("calc-km-per-day").value = km;
    document.getElementById("calc-extra-km").value = extra;
    updatePricingCalc();
  }
  document.getElementById("booking").scrollIntoView({ behavior: "smooth" });
};

// ---- Booking Form ----
const bookingForm = document.getElementById("booking-form");
const pickupDate = document.getElementById("pickup-date");
const returnDate = document.getElementById("return-date");
const rentalDaysInput = document.getElementById("rental-days");
const estimatedRentalInput = document.getElementById("estimated-rental");

function calculateRentalDays() {
  if (!pickupDate || !returnDate || !pickupDate.value || !returnDate.value) return 1;
  const start = new Date(pickupDate.value);
  const end = new Date(returnDate.value);
  const diffMs = end - start;
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24)) || 1;
  return Math.max(1, days);
}

function updateRentalCalc() {
  const days = calculateRentalDays();
  rentalDaysInput.value = days;
  const select = document.getElementById("vehicle-select");
  const option = select.options[select.selectedIndex];
  if (!option) {
    estimatedRentalInput.value = formatINR(0);
    return;
  }
  const price = parseFloat(option.getAttribute("data-price")) || 0;
  const total = price * days;
  estimatedRentalInput.value = formatINR(total);
}

if (pickupDate && returnDate) {
  pickupDate.addEventListener("change", updateRentalCalc);
  returnDate.addEventListener("change", updateRentalCalc);
  const today = new Date().toISOString().split("T")[0];
  pickupDate.min = today;
  returnDate.min = today;
}
// ---- Pricing Calculator ----
const calcInputs = ["calc-daily-rate", "calc-days", "calc-km-per-day", "calc-extra-km"];

function updatePricingCalc() {
  const dailyRate = parseFloat(document.getElementById("calc-daily-rate").value) || 0;
  const days = parseInt(document.getElementById("calc-days").value) || 1;
  const kmPerDay = parseFloat(document.getElementById("calc-km-per-day").value) || 0;
  const extraKm = parseFloat(document.getElementById("calc-extra-km").value) || 0;

  const baseRental = dailyRate * days;
  const includedKm = kmPerDay * days;

  document.getElementById("calc-base-rental").textContent = formatINR(baseRental);
  document.getElementById("calc-included-km").textContent = includedKm + " km";
  document.getElementById("calc-total").textContent = formatINR(baseRental);
}

calcInputs.forEach((id) => {
  const el = document.getElementById(id);
  if (el) el.addEventListener("input", updatePricingCalc);
});

// ---- Auth: Toggle Login/Register ----
const toggleToRegister = document.getElementById("toggle-to-register");
const toggleToLogin = document.getElementById("toggle-to-login");
const loginForm = document.getElementById("login-form");
const registerForm = document.getElementById("register-form");

if (toggleToRegister && toggleToLogin) {
  toggleToRegister.addEventListener("click", () => {
    loginForm.style.display = "none";
    registerForm.style.display = "block";
    toggleToRegister.style.display = "none";
    toggleToLogin.style.display = "block";
  });
  toggleToLogin.addEventListener("click", () => {
    loginForm.style.display = "block";
    registerForm.style.display = "none";
    toggleToRegister.style.display = "block";
    toggleToLogin.style.display = "none";
  });
}

// ---- Auth Form Submit Handlers ----
function setupAuthForm(formId, successMsg) {
  const form = document.getElementById(formId);
  if (!form) return;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type="submit"]');
    const originalText = btn.textContent;
    btn.textContent = "Processing...";
    btn.disabled = true;

    try {
      await new Promise((r) => setTimeout(r, 1000));
      alert(successMsg);
      form.reset();
    } catch (err) {
      alert("Something went wrong. Please try again.");
    } finally {
      btn.textContent = originalText;
      btn.disabled = false;
    }
  });
}

setupAuthForm("login-form", "Login successful! (Demo mode - no real authentication)");
setupAuthForm("register-form", "Account created! (Demo mode - no real storage)");
setupAuthForm("admin-login-form", "Admin login successful! (Demo mode)");
setupAuthForm("vendor-login-form", "Vendor login successful! (Demo mode)");

// ---- Contact Form ----
const contactForm = document.getElementById("contact-form");
if (contactForm) {
  contactForm.addEventListener("submit", (e) => {
    e.preventDefault();
    alert("Thank you for your message! We'll get back to you soon. For booking enquiries, please WhatsApp us directly.");
    contactForm.reset();
  });
}

// ---- Dashboard Navigation ----
function showDashboard(sectionId) {
  $$(".dashboard").forEach((el) => el.style.display = "none");
  const target = document.getElementById(sectionId);
  if (target) target.style.display = "block";
  target.scrollIntoView({ behavior: "smooth" });
}

// ---- Initialize ----
document.addEventListener("DOMContentLoaded", () => {
  fetchVehicles();
  fetchServices();
  updatePricingCalc();
});

// ---- Booking Form Submit ----
if (bookingForm) bookingForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = document.getElementById("submit-booking");
  const originalText = btn.textContent;
  btn.textContent = "Sending...";
  btn.disabled = true;

  const formData = new FormData(bookingForm);
  const data = Object.fromEntries(formData.entries());
  data.rentalDays = calculateRentalDays();

  const select = document.getElementById("vehicle-select");
  const option = select.options[select.selectedIndex];
  data.estimatedRental = parseFloat(option?.getAttribute("data-price") || 0) * data.rentalDays;
  data.extraKmRate = parseFloat(option?.getAttribute("data-extra") || 20);

  // Build WhatsApp message
  const whatsappText = encodeURIComponent(
    `Hello DRIVE YOUR DREAMS,\n\nI would like to make a booking enquiry:\n\n` +
    `Customer: ${data.customerName}\n` +
    `Vehicle: ${data.vehicleName}\n` +
    `Pickup: ${data.pickupLocation}\n` +
    `Drop: ${data.dropLocation}\n` +
    `Pickup Date: ${data.pickupDate}\n` +
    `Return Date: ${data.returnDate}\n` +
    `Rental Duration: ${data.rentalDays} day(s)\n` +
    `Estimated Rental: ${formatINR(data.estimatedRental)}\n` +
    `Extra KM Rate: ${formatINR(data.extraKmRate)}/km\n\n` +
    `Please confirm availability and payment details.\nThank you.`
  );
  const whatsappUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${whatsappText}`;

  try {
    // Try API first
    const res = await fetch(`${API_BASE}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerName: data.customerName,
        customerEmail: data.customerEmail,
        customerPhone: data.customerPhone,
        vehicleName: data.vehicleName,
        pickupLocation: data.pickupLocation,
        dropLocation: data.dropLocation,
        pickupDate: data.pickupDate,
        returnDate: data.returnDate,
        pickupTime: data.pickupTime,
        returnTime: data.returnTime,
        rentalDays: data.rentalDays,
        includedKm: parseFloat(option?.getAttribute("data-km") || 200),
        estimatedRental: data.estimatedRental,
        extraKmRate: data.extraKmRate,
      }),
    });

    const resultDiv = document.getElementById("booking-result");
    if (res.ok) {
      const result = await res.json();
      resultDiv.innerHTML = `
        <div style="padding:var(--space-4);background:var(--color-navy);color:var(--color-white);border-radius:var(--radius-lg);margin-top:var(--space-4);">
          <strong>Enquiry Submitted!</strong><br/>
          Booking Reference: <strong>${result.booking?.booking_reference || "N/A"}</strong><br/>
          <a href="${result.whatsappUrl || whatsappUrl}" target="_blank" rel="noopener" class="btn-whatsapp" style="margin-top:var(--space-2);display:inline-block;">Open WhatsApp to Confirm</a>
        </div>`;
      resultDiv.style.display = "block";
      bookingForm.reset();
      rentalDaysInput.value = "1";
      estimatedRentalInput.value = formatINR(0);
    } else {
      throw new Error("API failed");
    }
  } catch (err) {
    // Fallback: open WhatsApp directly
    window.open(whatsappUrl, "_blank");
    const resultDiv = document.getElementById("booking-result");
    resultDiv.innerHTML = `
      <div style="padding:var(--space-4);background:var(--color-navy);color:var(--color-white);border-radius:var(--radius-lg);margin-top:var(--space-4);">
        <strong>Opening WhatsApp...</strong><br/>
        Your enquiry details are ready in WhatsApp. Please send the message to confirm your booking.
      </div>`;
    resultDiv.style.display = "block";
  } finally {
    btn.textContent = originalText;
    btn.disabled = false;
  }
});

function populateVehicleSelect(vehicles) {
  const select = document.getElementById("vehicle-select");
  select.innerHTML = '<option value="">Choose a vehicle</option>' +
    vehicles.map((v) => `<option value="${v.name}" data-price="${v.daily_price}" data-km="${v.km_per_day}" data-extra="${v.extra_km_rate}">${v.name}</option>`).join("");
}

// ---- Fetch & Render Services ----
async function fetchServices() {
  try {
    const res = await fetch(`${API_BASE}/api/services`);
    const data = await res.json();
    renderServices(data.services || []);
  } catch (err) {
    console.error("Failed to fetch services", err);
  }
}

function renderServices(services) {
  const grid = document.getElementById("services-grid");
  grid.innerHTML = services.map((s) => `
    <div class="service-card">
      <div class="service-number">${s.number}</div>
      <h3>${s.title}</h3>
      <p>${s.description}</p>
    </div>
  `).join("");
}
const header = $("#site-header");
window.addEventListener("scroll", () => {
  if (window.scrollY > 50) {
    header.style.boxShadow = "0 4px 20px rgba(0,0,0,0.08)";
  } else {
    header.style.boxShadow = "none";
  }
});

// Smooth scroll for all anchor links
$$('a[href^="#"]').forEach((anchor) => {
  anchor.addEventListener("click", (e) => {
    const target = document.querySelector(anchor.getAttribute("href"));
    if (target) {
      e.preventDefault();
      target.scrollIntoView({ behavior: "smooth" });
    }
  });
});