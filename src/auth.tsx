import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { IS_FRONTEND_PREVIEW_MODE, PREVIEW_CUSTOMER_USER } from "./previewMode";

export type AuthUser = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: "customer" | "admin" | "vendor";
  kycVerified: boolean;
  city: string;
  state: string;
  createdAt: string | null;
};

type AuthActionResult = {
  ok: boolean;
  user?: AuthUser;
  error?: string;
  message?: string;
  devResetCode?: string;
};

type AuthContextValue = {
  user: AuthUser | null;
  loading: boolean;
  refreshSession: () => Promise<AuthUser | null>;
  login: (params: { email: string; password: string; rememberMe: boolean }) => Promise<AuthActionResult>;
  register: (params: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
  }) => Promise<AuthActionResult>;
  logout: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<AuthActionResult>;
  resetPassword: (params: {
    email: string;
    code: string;
    newPassword: string;
  }) => Promise<AuthActionResult>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async (): Promise<AuthUser | null> => {
    if (IS_FRONTEND_PREVIEW_MODE) {
      setUser(PREVIEW_CUSTOMER_USER);
      setLoading(false);
      return PREVIEW_CUSTOMER_USER;
    }
    try {
      const res = await fetch("/api/auth/me", { credentials: "include" });
      if (!res.ok) {
        setUser(null);
        return null;
      }
      const data = await res.json().catch(() => null);
      if (data?.authenticated && data?.user) {
        setUser(data.user);
        return data.user;
      }
      setUser(null);
      return null;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const login = useCallback(
    async ({ email, password, rememberMe }: { email: string; password: string; rememberMe: boolean }) => {
      try {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ email, password, rememberMe }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.user) {
          const fallbackError =
            res.status === 404
              ? "Authentication endpoint was not found. Please refresh and try again."
              : res.status >= 500
                ? "Authentication service is temporarily unavailable. Please try again shortly."
                : "Invalid email address or password.";
          return { ok: false, error: data?.error || fallbackError };
        }
        setUser(data.user);
        return { ok: true, user: data.user, message: data.message };
      } catch {
        return { ok: false, error: "Unable to reach the authentication server. Please try again." };
      }
    },
    []
  );

  const register = useCallback(
    async ({
      fullName,
      email,
      phone,
      password,
    }: {
      fullName: string;
      email: string;
      phone: string;
      password: string;
    }) => {
      try {
        const res = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ fullName, email, phone, password }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.user) {
          const fallbackError =
            res.status === 404
              ? "Registration endpoint was not found. Please refresh and try again."
              : res.status >= 500
                ? "Account registration is temporarily unavailable. Please try again shortly."
                : "Unable to create account. Please check your details.";
          return { ok: false, error: data?.error || fallbackError };
        }
        setUser(data.user);
        return { ok: true, user: data.user, message: data.message };
      } catch {
        return { ok: false, error: "Unable to reach the authentication server. Please try again." };
      }
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });
    } finally {
      setUser(null);
    }
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return { ok: false, error: data?.error || "Could not initiate password reset." };
      }
      return {
        ok: true,
        message: data?.message || "If an account exists for that email, a reset code has been issued.",
        devResetCode: data?.devResetCode,
      };
    } catch {
      return { ok: false, error: "Unable to reach the authentication server. Please try again." };
    }
  }, []);

  const resetPassword = useCallback(
    async ({ email, code, newPassword }: { email: string; code: string; newPassword: string }) => {
      try {
        const res = await fetch("/api/auth/reset-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ email, code, newPassword }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          return { ok: false, error: data?.error || "Could not reset password. Please verify your code." };
        }
        return { ok: true, message: data?.message || "Password updated successfully. You may now log in." };
      } catch {
        return { ok: false, error: "Unable to reach the authentication server. Please try again." };
      }
    },
    []
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        refreshSession,
        login,
        register,
        logout,
        requestPasswordReset,
        resetPassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside an AuthProvider");
  }
  return ctx;
}
