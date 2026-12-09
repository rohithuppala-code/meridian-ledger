"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import type { Permission, UserRole } from "@/lib/auth";
import type { TelemetryEvent } from "@/lib/events";

export interface SessionInfo {
  userId: string;
  organizationId: string;
  email: string;
  name: string;
  role: UserRole;
  authMethod: string;
  permissions: Permission[];
}

export interface DemoIdentity {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  avatarInitials: string;
}

export interface OrganizationInfo {
  id: string;
  name: string;
  slug: string;
  environment: string;
  baseCurrency: string;
}

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: "info" | "success" | "warning" | "danger";
}

interface AppContextValue {
  theme: "dark" | "light";
  toggleTheme: () => void;
  session: SessionInfo | null;
  organization: OrganizationInfo | null;
  demoIdentities: DemoIdentity[];
  loadingSession: boolean;
  sseConnected: boolean;
  liveEvents: TelemetryEvent[];
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, "id">) => void;
  dismissToast: (id: string) => void;
  refreshSession: () => Promise<void>;
  switchRole: (role: UserRole) => Promise<void>;
  can: (permission: Permission) => boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

function subscribeTheme(callback: () => void) {
  window.addEventListener("meridian-theme-change", callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener("meridian-theme-change", callback);
    window.removeEventListener("storage", callback);
  };
}

function getClientThemeSnapshot(): "dark" | "light" {
  return window.localStorage.getItem("meridian-theme") === "light" ? "light" : "dark";
}

function getServerThemeSnapshot(): "dark" | "light" {
  return "dark";
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const theme = useSyncExternalStore(
    subscribeTheme,
    getClientThemeSnapshot,
    getServerThemeSnapshot,
  );
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [organization, setOrganization] = useState<OrganizationInfo | null>(null);
  const [demoIdentities, setDemoIdentities] = useState<DemoIdentity[]>([]);
  const [loadingSession, setLoadingSession] = useState(true);
  const [sseConnected, setSseConnected] = useState(false);
  const [liveEvents, setLiveEvents] = useState<TelemetryEvent[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((toast: Omit<ToastMessage, "id">) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  const toggleTheme = useCallback(() => {
    const next = theme === "dark" ? "light" : "dark";
    window.localStorage.setItem("meridian-theme", next);
    document.documentElement.classList.toggle("dark", next === "dark");
    window.dispatchEvent(new Event("meridian-theme-change"));
  }, [theme]);

  const refreshSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setSession(data.session ?? null);
      setOrganization(data.organization ?? null);
      setDemoIdentities(data.demoIdentities ?? []);
    } finally {
      setLoadingSession(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setSession(data.session ?? null);
        setOrganization(data.organization ?? null);
        setDemoIdentities(data.demoIdentities ?? []);
      })
      .finally(() => {
        if (active) setLoadingSession(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Real-time Server-Sent Events subscription
  useEffect(() => {
    if (!session) return;
    const es = new EventSource("/api/events/stream");

    es.addEventListener("connected", (ev) => {
      setSseConnected(true);
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { recent?: TelemetryEvent[] };
        if (parsed.recent && parsed.recent.length > 0) {
          setLiveEvents((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            const merged = [...prev];
            for (const item of parsed.recent ?? []) {
              if (!seen.has(item.id)) merged.push(item);
            }
            return merged.slice(0, 20);
          });
        }
      } catch {
        // ignore parse error
      }
    });

    es.addEventListener("telemetry", (ev) => {
      try {
        const event = JSON.parse((ev as MessageEvent).data) as TelemetryEvent;
        setLiveEvents((prev) => [event, ...prev.filter((e) => e.id !== event.id)].slice(0, 25));
        pushToast({
          title: event.title,
          description: event.detail,
          tone: event.severity,
        });
      } catch {
        // ignore parse error
      }
    });

    es.onerror = () => {
      setSseConnected(false);
    };

    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [session?.organizationId, session?.userId, pushToast, session]);

  const switchRole = useCallback(
    async (role: UserRole) => {
      const res = await fetch("/api/auth/switch-role", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      if (!res.ok) {
        const err = await res.json();
        pushToast({ title: "Role Switch Failed", description: err.error, tone: "danger" });
        return;
      }
      await refreshSession();
      pushToast({
        title: `Active Role Switched -> ${role}`,
        description: "RBAC permissions & JWT session updated.",
        tone: "info",
      });
    },
    [pushToast, refreshSession],
  );

  const can = useCallback(
    (permission: Permission) => {
      if (!session) return false;
      return session.permissions.includes(permission);
    },
    [session],
  );

  return (
    <AppContext.Provider
      value={{
        theme,
        toggleTheme,
        session,
        organization,
        demoIdentities,
        loadingSession,
        sseConnected,
        liveEvents,
        toasts,
        pushToast,
        dismissToast,
        refreshSession,
        switchRole,
        can,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useApp must be used inside AppProvider");
  }
  return ctx;
}
