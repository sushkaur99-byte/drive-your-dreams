import { Route, Routes, useLocation } from "react-router-dom";
import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { FloatingWhatsApp, Footer, Header } from "./components";
import type { Vehicle } from "./data";
import { useAuth } from "./auth";
import { IS_FRONTEND_PREVIEW_MODE } from "./previewMode";
import { FAST_EASE } from "./motion";
import type { PlatformDialogMode } from "./workspaces";
import {
  AboutPage,
  ContactPage,
  FleetPage,
  HomePage,
  NotFoundPage,
  OffersPage,
  ServicesPage,
  VehicleDetailsPage,
} from "./pages";

const WorkspaceDialog = lazy(() =>
  import("./workspaces").then((m) => ({ default: m.WorkspaceDialog }))
);
const CustomerDashboard = lazy(() =>
  import("./dashboards").then((m) => ({ default: m.CustomerDashboard }))
);
const AdminDashboard = lazy(() =>
  import("./AdminDashboard").then((m) => ({ default: m.AdminDashboard }))
);
const VendorDashboard = lazy(() =>
  import("./VendorDashboard").then((m) => ({ default: m.VendorDashboard }))
);

function PortalSuspenseFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        minHeight: "60vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "var(--bg-obsidian, #0b0a09)",
        color: "var(--text-muted, #b8b0a4)",
        fontSize: "0.92rem",
        letterSpacing: "0.08em",
        textTransform: "uppercase",
      }}
    >
      Loading portal…
    </div>
  );
}

function scrollToHashTarget(hash: string) {
  if (!hash) return false;
  const targetId = decodeURIComponent(hash.slice(1));
  const target = document.getElementById(targetId);
  if (!target) return false;
  const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "instant"
    : "smooth";
  target.scrollIntoView({ behavior, block: "start" });
  return true;
}

const WELCOME_DISMISSED_KEY = "dyd_welcome_popup_dismissed";

export default function App() {
  const location = useLocation();
  const { pathname, hash } = location;
  const { user, loading: authLoading } = useAuth();
  const [dialog, setDialog] = useState<{ mode: PlatformDialogMode; vehicle?: Vehicle } | null>(null);

  const isDashboardRoute =
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/customer") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/vendor");

  useEffect(() => {
    if (!hash) {
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }

    if (scrollToHashTarget(hash)) return;

    const timer = window.setTimeout(() => {
      scrollToHashTarget(hash);
    }, 220);

    return () => window.clearTimeout(timer);
  }, [pathname, hash]);

  // Automatic welcome authentication popup on fresh unauthenticated visit
  useEffect(() => {
    if (IS_FRONTEND_PREVIEW_MODE || authLoading || user || isDashboardRoute) return;
    try {
      if (sessionStorage.getItem(WELCOME_DISMISSED_KEY) === "true") return;
    } catch {
      // If sessionStorage is unavailable, still allow popup once per mount
    }
    setDialog((current) => current ?? { mode: "login" });
  }, [authLoading, user, isDashboardRoute]);

  const openDialog = useCallback((mode: PlatformDialogMode, vehicle?: Vehicle) => {
    setDialog({ mode, vehicle });
  }, []);

  const closeDialog = useCallback(() => {
    if (dialog?.mode === "login") {
      try {
        sessionStorage.setItem(WELCOME_DISMISSED_KEY, "true");
      } catch {
        // ignore storage errors
      }
    }
    setDialog(null);
  }, [dialog]);

  return (
    <MotionConfig reducedMotion="user">
      <div className={`site-shell ${isDashboardRoute ? "site-shell--dashboard" : ""}`}>
        {!isDashboardRoute && <Header onOpenWorkspace={() => openDialog("login")} />}
        <main id="main-content">
          <AnimatePresence
            initial={false}
            mode="wait"
            onExitComplete={() => {
              if (!hash) {
                window.scrollTo({ top: 0, behavior: "instant" });
              } else {
                window.requestAnimationFrame(() => scrollToHashTarget(hash));
              }
            }}
          >
            <motion.div
              animate={{ opacity: 1 }}
              className="route-transition-shell"
              exit={{ opacity: 0 }}
              initial={{ opacity: 0.94 }}
              key={pathname}
              transition={{ duration: 0.16, ease: FAST_EASE }}
            >
              <Routes location={location}>
                <Route path="/" element={<HomePage onOpenDialog={openDialog} />} />
                <Route path="/fleet" element={<FleetPage />} />
                <Route
                  path="/fleet/:slug"
                  element={<VehicleDetailsPage onOpenBooking={(vehicle) => openDialog("booking", vehicle)} />}
                />
                <Route path="/services" element={<ServicesPage />} />
                <Route path="/offers" element={<OffersPage onOpenBooking={(vehicle) => openDialog("booking", vehicle)} />} />
                <Route path="/about" element={<AboutPage />} />
                <Route path="/contact" element={<ContactPage />} />

                {/* Dashboards */}
                <Route
                  path="/dashboard"
                  element={
                    <Suspense fallback={<PortalSuspenseFallback />}>
                      <CustomerDashboard
                        onOpenBooking={() => openDialog("booking")}
                        onOpenLogin={() => openDialog("login")}
                      />
                    </Suspense>
                  }
                />
                <Route
                  path="/customer/dashboard"
                  element={
                    <Suspense fallback={<PortalSuspenseFallback />}>
                      <CustomerDashboard
                        onOpenBooking={() => openDialog("booking")}
                        onOpenLogin={() => openDialog("login")}
                      />
                    </Suspense>
                  }
                />
                <Route
                  path="/admin"
                  element={
                    <Suspense fallback={<PortalSuspenseFallback />}>
                      <AdminDashboard onOpenLogin={() => openDialog("login")} />
                    </Suspense>
                  }
                />
                <Route
                  path="/admin/dashboard"
                  element={
                    <Suspense fallback={<PortalSuspenseFallback />}>
                      <AdminDashboard onOpenLogin={() => openDialog("login")} />
                    </Suspense>
                  }
                />
                <Route
                  path="/vendor"
                  element={
                    <Suspense fallback={<PortalSuspenseFallback />}>
                      <VendorDashboard onOpenLogin={() => openDialog("login")} />
                    </Suspense>
                  }
                />
                <Route
                  path="/vendor/dashboard"
                  element={
                    <Suspense fallback={<PortalSuspenseFallback />}>
                      <VendorDashboard onOpenLogin={() => openDialog("login")} />
                    </Suspense>
                  }
                />

                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </motion.div>
          </AnimatePresence>
        </main>
        {!isDashboardRoute && <Footer onOpenPartnership={() => openDialog("partnership")} />}
        <FloatingWhatsApp />
        <Suspense fallback={null}>
          <AnimatePresence>
            {dialog && (
              <WorkspaceDialog
                key={`${dialog.mode}-${dialog.vehicle?.slug ?? "default"}`}
                mode={dialog.mode}
                onClose={closeDialog}
                vehicle={dialog.vehicle}
              />
            )}
          </AnimatePresence>
        </Suspense>
      </div>
    </MotionConfig>
  );
}
