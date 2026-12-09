import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatCents(cents: number, currency = "USD", compact = false): string {
  const absDollars = Math.abs(cents) / 100;
  const sign = cents < 0 ? "-" : "";

  if (compact) {
    if (absDollars >= 1_000_000) {
      return `${sign}$${(absDollars / 1_000_000).toFixed(2)}M`;
    }
    if (absDollars >= 1_000) {
      return `${sign}$${(absDollars / 1_000).toFixed(1)}K`;
    }
  }

  return (
    sign +
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(absDollars)
  );
}

export function parseDollarsToCents(raw: string | number): number {
  const num = typeof raw === "number" ? raw : Number(String(raw).replace(/[$,\s]/g, ""));
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error("Amount must be a positive finite number");
  }
  return Math.round(num * 100);
}

export function formatRelativeTime(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const sec = Math.max(0, Math.floor(diffMs / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return `${days}d ago`;
}
