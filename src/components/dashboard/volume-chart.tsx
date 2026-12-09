"use client";

import React, { useState } from "react";
import { Card, CardHeader } from "@/components/ui/primitives";
import { cn, formatCents } from "@/lib/utils";

export interface DailySeriesPoint {
  date: string;
  settledCents: number;
  heldCents: number;
  count: number;
}

export function VolumeChart({
  series,
  range,
  onRangeChange,
}: {
  series: DailySeriesPoint[];
  range: "7d" | "14d" | "30d";
  onRangeChange: (next: "7d" | "14d" | "30d") => void;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const maxCents = Math.max(
    100_000,
    ...series.map((p) => p.settledCents + p.heldCents),
  );

  const activePoint = hoverIdx !== null ? series[hoverIdx] : series.at(-1);

  return (
    <Card>
      <CardHeader
        title="Settlement Volume & Risk Holds"
        subtitle={
          activePoint
            ? `${activePoint.date} · Settled ${formatCents(activePoint.settledCents, "USD", true)} · Held ${formatCents(activePoint.heldCents, "USD", true)} (${activePoint.count} txns)`
            : "Daily treasury throughput"
        }
        action={
          <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
            {(["7d", "14d", "30d"] as const).map((opt) => (
              <button
                key={opt}
                onClick={() => onRangeChange(opt)}
                className={cn(
                  "cursor-pointer rounded-md px-2.5 py-1 font-mono text-[11px] font-medium uppercase transition",
                  range === opt
                    ? "bg-sky-500 text-slate-950"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]",
                )}
              >
                {opt}
              </button>
            ))}
          </div>
        }
      />

      <div className="p-5">
        <div className="flex h-48 items-end gap-1.5">
          {series.map((point, idx) => {
            const settledPct = Math.round((point.settledCents / maxCents) * 100);
            const heldPct = Math.round((point.heldCents / maxCents) * 100);
            const isHovered = hoverIdx === idx;

            return (
              <div
                key={point.date}
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
                className="group flex h-full flex-1 flex-col items-center justify-end gap-1.5"
              >
                <div className="relative flex h-40 w-full flex-col justify-end overflow-hidden rounded-t-md bg-slate-500/8">
                  {heldPct > 0 && (
                    <div
                      style={{ height: `${Math.max(4, heldPct)}%` }}
                      className="w-full bg-amber-500/80 transition-all"
                    />
                  )}
                  {settledPct > 0 && (
                    <div
                      style={{ height: `${Math.max(4, settledPct)}%` }}
                      className={cn(
                        "w-full transition-all",
                        isHovered ? "bg-emerald-400" : "bg-emerald-500/85",
                      )}
                    />
                  )}
                </div>
                <span className="font-mono text-[9px] text-[var(--text-muted)]">
                  {series.length <= 14 || idx % 3 === 0 ? point.date.slice(5) : ""}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-[var(--border-subtle)] pt-3 text-xs">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
              <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />
              Settled Volume
            </span>
            <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
              <span className="h-2.5 w-2.5 rounded-xs bg-amber-500" />
              Risk-Held Exposure
            </span>
          </div>
          <span className="font-mono text-[11px] text-[var(--text-muted)]">
            Peak Day: {formatCents(maxCents, "USD", true)}
          </span>
        </div>
      </div>
    </Card>
  );
}
