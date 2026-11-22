import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Eye, EyeOff, Loader2, Lock, Mail, Phone, User as UserIcon, KeyRound, CheckCircle2, AlertCircle } from "lucide-react";
import type { Vehicle } from "./data";
import { ArrowIcon } from "./components";
import { useAuth } from "./auth";
import {
  FAST_EASE,
  LUXURY_EASE,
  TACTILE_TAP,
  modalBackdropVariants,
  modalPanelVariants,
} from "./motion";

export type PlatformDialogMode = "booking" | "login" | "partnership" | "workspace";
type AuthViewMode = "login" | "signup" | "forgot" | "reset";

export function WorkspaceDialog({
  mode,
  vehicle,
  onClose,
}: {
  mode: PlatformDialogMode;
  vehicle?: Vehicle;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const shouldReduceMotion = useReducedMotion();
  const { user, login, register, requestPasswordReset, resetPassword } = useAuth();
  const dialogRef = useRef<HTMLElement>(null);

  const [view, setView] = useState(mode);
  const [authMode, setAuthMode] = useState<AuthViewMode>("login");

  // Form fields
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [resetCode, setResetCode] = useState("");
  const [devResetHint, setDevResetHint] = useState<string | null>(null);

  // Show/hide password toggles
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // UI feedback
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [partnerNotice, setPartnerNotice] = useState("");

  useEffect(() => {
    setView(mode);
    setAuthMode("login");
    setErrorMessage(null);
    setSuccessMessage(null);
    setDevResetHint(null);
    setPartnerNotice("");
  }, [mode]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key === "Tab" && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  const switchAuthMode = (nextMode: AuthViewMode) => {
    setAuthMode(nextMode);
    setErrorMessage(null);
    setSuccessMessage(null);
    setShowPassword(false);
    setShowConfirmPassword(false);
  };

  const redirectByRole = (role: "customer" | "admin" | "vendor") => {
    if (role === "admin") {
      navigate("/admin");
    } else if (role === "vendor") {
      navigate("/vendor");
    } else {
      navigate("/dashboard");
    }
  };

  async function handleAuthSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (authMode === "login") {
      if (!email.trim() || !password) {
        setErrorMessage("Please enter both your email address and password.");
        return;
      }
      setIsSubmitting(true);
      const res = await login({ email: email.trim(), password, rememberMe });
      setIsSubmitting(false);

      if (!res.ok || !res.user) {
        setErrorMessage(res.error || "Invalid email address or password.");
        return;
      }

      setSuccessMessage("Welcome back! Redirecting to your account...");
      setTimeout(() => {
        onClose();
        redirectByRole(res.user!.role);
      }, 350);
      return;
    }

    if (authMode === "signup") {
      if (fullName.trim().length < 2) {
        setErrorMessage("Please enter your full name.");
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
        setErrorMessage("Please enter a valid email address.");
        return;
      }
      if (phone.replace(/\D/g, "").length < 10) {
        setErrorMessage("Please enter a valid 10-digit phone number.");
        return;
      }
      if (password.length < 8) {
        setErrorMessage("Password must be at least 8 characters long.");
        return;
      }
      if (password !== confirmPassword) {
        setErrorMessage("Passwords do not match. Please confirm your password.");
        return;
      }

      setIsSubmitting(true);
      const res = await register({
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password,
      });
      setIsSubmitting(false);

      if (!res.ok || !res.user) {
        setErrorMessage(res.error || "Unable to create your account.");
        return;
      }

      setSuccessMessage("Account created! Redirecting to your dashboard...");
      setTimeout(() => {
        onClose();
        redirectByRole(res.user!.role);
      }, 400);
      return;
    }

    if (authMode === "forgot") {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
        setErrorMessage("Please enter a valid email address.");
        return;
      }
      setIsSubmitting(true);
      const res = await requestPasswordReset(email.trim());
      setIsSubmitting(false);

      if (!res.ok) {
        setErrorMessage(res.error || "Could not request password reset.");
        return;
      }

      setDevResetHint(res.devResetCode || null);
      setSuccessMessage(res.message || "Reset code generated. Enter it below to set a new password.");
      setAuthMode("reset");
      return;
    }

    if (authMode === "reset") {
      if (!resetCode.trim()) {
        setErrorMessage("Please enter the 6-digit reset code.");
        return;
      }
      if (password.length < 8) {
        setErrorMessage("New password must be at least 8 characters long.");
        return;
      }
      if (password !== confirmPassword) {
        setErrorMessage("Passwords do not match.");
        return;
      }

      setIsSubmitting(true);
      const res = await resetPassword({
        email: email.trim(),
        code: resetCode.trim(),
        newPassword: password,
      });
      setIsSubmitting(false);

      if (!res.ok) {
        setErrorMessage(res.error || "Invalid or expired reset code.");
        return;
      }

      setPassword("");
      setConfirmPassword("");
      setResetCode("");
      setDevResetHint(null);
      setAuthMode("login");
      setSuccessMessage(res.message || "Password updated. You may now log in.");
    }
  }

  async function handlePartnerSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const ownerName = String(formData.get("name") || "").trim();
    const businessName = String(formData.get("organization") || ownerName).trim();
    const phone = String(formData.get("phone") || "").trim();
    const interest = String(formData.get("interest") || "");

    if (interest.includes("Attach") && user) {
      try {
        const res = await fetch("/api/vendor/apply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ business_name: businessName, owner_name: ownerName, phone }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok || res.status === 409) {
          setPartnerNotice(data?.message || "Application saved! Opening your Vendor Portal...");
          setTimeout(() => {
            onClose();
            navigate("/vendor");
          }, 1000);
          return;
        }
        setPartnerNotice(data?.error || "Please complete your application in the Vendor Portal.");
        return;
      } catch {
        setPartnerNotice("Unable to submit right now. Please try again.");
        return;
      }
    }

    if (interest.includes("Attach") && !user) {
      setPartnerNotice("Please sign in or create an account to submit a fleet partner application.");
      setTimeout(() => {
        setView("login");
        setAuthMode("signup");
      }, 900);
      return;
    }

    setPartnerNotice("Enquiry received. Our Lucknow travel desk will reach out shortly.");
    setTimeout(() => onClose(), 1500);
  }

  const isLogin = view === "login";

  return (
    <motion.div
      animate="animate"
      className={`platform-backdrop ${isLogin ? "heritage-auth-backdrop" : ""}`}
      exit="exit"
      initial="initial"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      variants={modalBackdropVariants}
    >
      <motion.section
        animate="animate"
        aria-labelledby="platform-dialog-title"
        aria-modal="true"
        className={`platform-dialog ${isLogin ? "heritage-auth-dialog" : ""}`}
        exit="exit"
        initial="initial"
        ref={dialogRef}
        role="dialog"
        variants={modalPanelVariants}
      >
        <motion.button
          aria-label="Close dialog"
          autoFocus
          className={`platform-dialog-close ${isLogin ? "heritage-auth-close" : ""}`}
          onClick={onClose}
          type="button"
          whileHover={shouldReduceMotion ? undefined : { scale: 1.08 }}
          whileTap={shouldReduceMotion ? undefined : TACTILE_TAP}
        >
          ×
        </motion.button>

        {isLogin ? (
          <div className="heritage-auth-grid">
            {/* LEFT PANEL — LUCKNOW HERITAGE */}
            <motion.div
              animate={shouldReduceMotion ? undefined : { opacity: 1, x: 0 }}
              className="heritage-auth-visual"
              initial={shouldReduceMotion ? undefined : { opacity: 0.7, x: -12 }}
              transition={{ duration: 0.5, ease: LUXURY_EASE }}
            >
              {/* Cohesive Golden-Hour Lucknow Heritage & Luxury Sedan Campaign Photograph */}
              <img
                alt="Luxury Audi A6 sedan parked at Bara Imambara in Lucknow at golden hour"
                className="heritage-auth-bg-img"
                src="/images/hero/lucknow-auth-composite.jpg"
              />
              <div aria-hidden="true" className="heritage-auth-sunset-overlay" />

              {/* Subtle Nawabi Architectural Arch & Geometric Ornament */}
              <svg
                aria-hidden="true"
                className="heritage-auth-nawabi-arch"
                fill="none"
                preserveAspectRatio="none"
                viewBox="0 0 400 520"
              >
                <path
                  d="M28 520 V155 C28 102 95 74 200 26 C305 74 372 102 372 155 V520"
                  stroke="rgba(197, 164, 109, 0.34)"
                  strokeWidth="1.2"
                />
                <path
                  d="M42 520 V164 C42 116 105 90 200 46 C295 90 358 116 358 164 V520"
                  stroke="rgba(247, 243, 235, 0.16)"
                  strokeWidth="0.9"
                />
              </svg>

              {/* Heritage Heading & Supporting Text */}
              <div className="heritage-auth-visual-copy">
                <span className="heritage-auth-emblem" aria-hidden="true">⚜</span>
                <p className="heritage-auth-welcome">Welcome to Lucknow</p>
                <p className="heritage-auth-tagline">Drive Your Dreams</p>
              </div>

              {/* Elegant Curved Divider (Desktop / Tablet) */}
              <svg
                aria-hidden="true"
                className="heritage-auth-curve"
                preserveAspectRatio="none"
                viewBox="0 0 80 600"
              >
                <path
                  d="M80 0 L80 600 L18 600 C68 470 0 350 42 220 C68 135 55 55 18 0 Z"
                  fill="#F7F1E8"
                />
                <path
                  d="M18 0 C55 55 68 135 42 220 C0 350 68 470 18 600"
                  fill="none"
                  stroke="rgba(197, 164, 109, 0.55)"
                  strokeWidth="1.5"
                />
              </svg>
            </motion.div>

            {/* RIGHT PANEL — AUTHENTICATION FORM (EMAIL + PASSWORD ONLY) */}
            <div className="heritage-auth-form-panel">
              <div className="heritage-auth-form-inner">
                <div className="heritage-auth-brand">
                  <span aria-hidden="true" className="brand-monogram">DYD</span>
                  <div className="heritage-auth-brand-text">
                    <span className="brand-caption">DRIVE YOUR DREAMS</span>
                    <span className="heritage-auth-brand-sub">LUCKNOW · LUXURY MOBILITY</span>
                  </div>
                </div>

                <AnimatePresence mode="wait">
                  <motion.div
                    animate={{ opacity: 1, y: 0 }}
                    className="heritage-auth-mode-wrap"
                    exit={{ opacity: 0, y: shouldReduceMotion ? 0 : -6 }}
                    initial={{ opacity: 0, y: shouldReduceMotion ? 0 : 8 }}
                    key={authMode}
                    transition={{ duration: 0.22, ease: LUXURY_EASE }}
                  >
                    <div className="heritage-auth-header">
                      <h2 id="platform-dialog-title" className="heritage-auth-heading">
                        {authMode === "login" && "Login to Continue"}
                        {authMode === "signup" && "Create Your Account"}
                        {authMode === "forgot" && "Forgot Password"}
                        {authMode === "reset" && "Reset Your Password"}
                      </h2>
                      <p className="heritage-auth-subtitle">
                        {authMode === "login" && "Access your account to book, manage and more."}
                        {authMode === "signup" && "Register with Drive Your Dreams to reserve and manage your journeys."}
                        {authMode === "forgot" && "Enter your registered email address to receive a password reset code."}
                        {authMode === "reset" && "Enter your 6-digit reset code and choose a new password."}
                      </p>
                    </div>

                    {errorMessage && (
                      <div className="heritage-auth-alert heritage-auth-alert--error" role="alert">
                        <AlertCircle size={16} />
                        <span>{errorMessage}</span>
                      </div>
                    )}

                    {successMessage && (
                      <div className="heritage-auth-alert heritage-auth-alert--success" role="status">
                        <CheckCircle2 size={16} />
                        <span>{successMessage}</span>
                      </div>
                    )}

                    {devResetHint && authMode === "reset" && (
                      <div className="heritage-auth-dev-hint" role="status">
                        Development reset code: <strong>{devResetHint}</strong>
                      </div>
                    )}

                    <form className="heritage-auth-form" onSubmit={handleAuthSubmit} noValidate>
                      {authMode === "signup" && (
                        <div className="heritage-field">
                          <label htmlFor="auth-full-name">Full Name</label>
                          <div className="heritage-input-wrap">
                            <UserIcon size={16} className="heritage-input-icon" />
                            <input
                              id="auth-full-name"
                              name="fullName"
                              type="text"
                              autoComplete="name"
                              placeholder="Enter your full name"
                              value={fullName}
                              onChange={(e) => setFullName(e.target.value)}
                              required
                            />
                          </div>
                        </div>
                      )}

                      <div className="heritage-field">
                        <label htmlFor="auth-email">Email Address</label>
                        <div className="heritage-input-wrap">
                          <Mail size={16} className="heritage-input-icon" />
                          <input
                            id="auth-email"
                            name="email"
                            type="email"
                            autoComplete="email"
                            placeholder="you@example.com"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            required
                          />
                        </div>
                      </div>

                      {authMode === "signup" && (
                        <div className="heritage-field">
                          <label htmlFor="auth-phone">Phone Number</label>
                          <div className="heritage-input-wrap">
                            <Phone size={16} className="heritage-input-icon" />
                            <input
                              id="auth-phone"
                              name="phone"
                              type="tel"
                              autoComplete="tel"
                              placeholder="+91 98765 43210"
                              value={phone}
                              onChange={(e) => setPhone(e.target.value)}
                              required
                            />
                          </div>
                        </div>
                      )}

                      {authMode === "reset" && (
                        <div className="heritage-field">
                          <label htmlFor="auth-reset-code">6-Digit Reset Code</label>
                          <div className="heritage-input-wrap">
                            <KeyRound size={16} className="heritage-input-icon" />
                            <input
                              id="auth-reset-code"
                              name="resetCode"
                              type="text"
                              inputMode="numeric"
                              placeholder="Enter 6-digit code"
                              value={resetCode}
                              onChange={(e) => setResetCode(e.target.value)}
                              required
                            />
                          </div>
                        </div>
                      )}

                      {(authMode === "login" || authMode === "signup" || authMode === "reset") && (
                        <div className="heritage-field">
                          <label htmlFor="auth-password">
                            {authMode === "reset" ? "New Password" : "Password"}
                          </label>
                          <div className="heritage-input-wrap">
                            <Lock size={16} className="heritage-input-icon" />
                            <input
                              id="auth-password"
                              name="password"
                              type={showPassword ? "text" : "password"}
                              autoComplete={authMode === "login" ? "current-password" : "new-password"}
                              placeholder={authMode === "login" ? "Enter your password" : "Minimum 8 characters"}
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              required
                            />
                            <button
                              aria-label={showPassword ? "Hide password" : "Show password"}
                              className="heritage-password-toggle"
                              onClick={() => setShowPassword((prev) => !prev)}
                              type="button"
                            >
                              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          </div>
                        </div>
                      )}

                      {(authMode === "signup" || authMode === "reset") && (
                        <div className="heritage-field">
                          <label htmlFor="auth-confirm-password">Confirm Password</label>
                          <div className="heritage-input-wrap">
                            <Lock size={16} className="heritage-input-icon" />
                            <input
                              id="auth-confirm-password"
                              name="confirmPassword"
                              type={showConfirmPassword ? "text" : "password"}
                              autoComplete="new-password"
                              placeholder="Re-enter your password"
                              value={confirmPassword}
                              onChange={(e) => setConfirmPassword(e.target.value)}
                              required
                            />
                            <button
                              aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                              className="heritage-password-toggle"
                              onClick={() => setShowConfirmPassword((prev) => !prev)}
                              type="button"
                            >
                              {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          </div>
                        </div>
                      )}

                      {authMode === "login" && (
                        <div className="heritage-auth-options">
                          <label className="heritage-remember-label">
                            <input
                              type="checkbox"
                              checked={rememberMe}
                              onChange={(e) => setRememberMe(e.target.checked)}
                            />
                            <span>Remember Me</span>
                          </label>
                          <button
                            className="heritage-forgot-link"
                            onClick={() => switchAuthMode("forgot")}
                            type="button"
                          >
                            Forgot Password?
                          </button>
                        </div>
                      )}

                      <motion.button
                        className="heritage-gold-btn"
                        disabled={isSubmitting}
                        type="submit"
                        whileHover={shouldReduceMotion || isSubmitting ? undefined : { y: -1.5 }}
                        whileTap={shouldReduceMotion || isSubmitting ? undefined : TACTILE_TAP}
                      >
                        {isSubmitting ? (
                          <>
                            <Loader2 size={16} className="heritage-spin" />
                            <span>
                              {authMode === "login" && "Signing In..."}
                              {authMode === "signup" && "Creating Account..."}
                              {authMode === "forgot" && "Sending Reset Code..."}
                              {authMode === "reset" && "Updating Password..."}
                            </span>
                          </>
                        ) : (
                          <>
                            <span>
                              {authMode === "login" && "Login"}
                              {authMode === "signup" && "Create Account"}
                              {authMode === "forgot" && "Send Reset Code"}
                              {authMode === "reset" && "Update Password"}
                            </span>
                            <ArrowIcon />
                          </>
                        )}
                      </motion.button>
                    </form>

                    <div className="heritage-auth-footer">
                      {authMode === "login" && (
                        <>
                          <span>Don&apos;t have an account?</span>
                          <button
                            className="heritage-switch-link"
                            onClick={() => switchAuthMode("signup")}
                            type="button"
                          >
                            Sign Up
                          </button>
                        </>
                      )}
                      {authMode === "signup" && (
                        <>
                          <span>Already have an account?</span>
                          <button
                            className="heritage-switch-link"
                            onClick={() => switchAuthMode("login")}
                            type="button"
                          >
                            Login
                          </button>
                        </>
                      )}
                      {(authMode === "forgot" || authMode === "reset") && (
                        <>
                          <span>Remembered your password?</span>
                          <button
                            className="heritage-switch-link"
                            onClick={() => switchAuthMode("login")}
                            type="button"
                          >
                            Back to Login
                          </button>
                        </>
                      )}
                    </div>

                    <div className="heritage-guest-row">
                      <button
                        className="heritage-guest-btn"
                        onClick={onClose}
                        type="button"
                      >
                        Continue as Guest
                      </button>
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>
        ) : (
          <div className="platform-dialog-content">
            <div className="platform-dialog-heading">
              <span className="eyebrow">
                {view === "booking" ? "Drive Your Dreams · Concierge" : "Drive Your Dreams · Partnership"}
              </span>
              <h2 id="platform-dialog-title">
                {vehicle
                  ? `Enquiry for ${vehicle.name}`
                  : view === "booking"
                    ? "Quick Booking Enquiry"
                    : "Partner with Drive Your Dreams"}
              </h2>
            </div>
            <form className="platform-form" onSubmit={handlePartnerSubmit}>
              <p className="platform-intro">
                A starting point for vehicle owners, corporate teams, and hospitality partners in Lucknow.
              </p>
              <div className="platform-form-grid">
                <label>
                  Your Name
                  <input autoComplete="name" name="name" placeholder="Name" required />
                </label>
                <label>
                  Business or Fleet Name
                  <input name="organization" placeholder="e.g. Awadh Prestige Cars" />
                </label>
                <label>
                  Phone Number
                  <input name="phone" placeholder="+91 98765 43210" required />
                </label>
                <label>
                  Vehicle or Partnership Type
                  <select defaultValue="" name="interest" required>
                    <option disabled value="">Select option</option>
                    <option>Attach Luxury Car / SUV to Fleet</option>
                    <option>Corporate Mobility Contract</option>
                    <option>Hotel &amp; Concierge Network</option>
                  </select>
                </label>
              </div>
              <motion.button
                className="button button--navy mt-3"
                type="submit"
                whileHover={{ y: -1 }}
                whileTap={TACTILE_TAP}
              >
                Submit Partnership Enquiry <ArrowIcon />
              </motion.button>
              <AnimatePresence>
                {partnerNotice && (
                  <motion.p
                    animate={{ opacity: 1, y: 0 }}
                    aria-live="polite"
                    className="platform-notice text-success"
                    exit={{ opacity: 0, y: -4 }}
                    initial={{ opacity: 0, y: 6 }}
                    transition={{ duration: 0.2, ease: FAST_EASE }}
                  >
                    {partnerNotice}
                  </motion.p>
                )}
              </AnimatePresence>
            </form>
          </div>
        )}
      </motion.section>
    </motion.div>
  );
}
