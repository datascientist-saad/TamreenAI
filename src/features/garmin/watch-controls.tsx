"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { Watch, X } from "lucide-react";
import { syncGarminAction } from "@/server/garmin-actions";
import type { GarminSnapshot } from "@/services/wearables/garmin-load";

function syncedLabel(value: string | null) {
  if (!value) return "Not synced yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not synced yet";
  return date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

function statusLabel(status: string, syncStatus: string, mode: string) {
  if (status === "connected" && syncStatus === "syncing") return "Synchronizing";
  if (status === "connected" && mode === "personal") return "Connected · Personal API";
  if (status === "connected" && syncStatus === "awaiting_push") return "Connected · awaiting push";
  if (status === "connected") return "Connected";
  if (status === "error") return "Needs reconnection";
  if (status === "pending") return "Pending";
  return "Not connected";
}

function SyncSubmit({
  label = "Sync now",
  className = "btn btn-ghost btn-sm",
  showIcon = false,
  forceSpin = false,
}: {
  label?: string;
  className?: string;
  showIcon?: boolean;
  forceSpin?: boolean;
}) {
  const { pending } = useFormStatus();
  const spinning = pending || forceSpin;
  return (
    <button type="submit" className={className} disabled={spinning} aria-busy={spinning}>
      {showIcon ? (
        <Watch
          size={14}
          strokeWidth={1.75}
          aria-hidden
          className={spinning ? "mr-1 inline animate-spin" : "mr-1 inline"}
        />
      ) : null}
      {spinning ? "Syncing…" : label}
    </button>
  );
}

export function GarminWatchControls({
  snapshot,
  returnTo = "/home",
}: {
  snapshot: GarminSnapshot | null;
  returnTo?: string;
}) {
  const router = useRouter();
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const connection = snapshot?.connection;
  const linked = Boolean(
    connection
    && (connection.status === "connected" || connection.status === "error" || connection.status === "pending"),
  );
  const syncing = connection?.syncStatus === "syncing";
  const deviceName = snapshot?.deviceName ?? null;

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative flex shrink-0 items-center gap-1">
      <button
        type="button"
        className="btn btn-ghost btn-sm min-h-11 min-w-11"
        aria-label={linked ? "Garmin device details" : "Connect Garmin"}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          if (!linked) {
            router.push("/devices");
            return;
          }
          setOpen((value) => !value);
        }}
      >
        <Watch
          size={16}
          strokeWidth={1.75}
          aria-hidden
          className={syncing ? "animate-spin text-maroon" : "text-maroon"}
        />
      </button>

      {linked ? (
        <form action={syncGarminAction} className="hidden sm:block">
          <input type="hidden" name="returnTo" value={returnTo} />
          <SyncSubmit forceSpin={syncing} />
        </form>
      ) : null}

      {open && linked && connection ? (
        <div
          id={panelId}
          role="dialog"
          aria-label="Garmin device details"
          className="absolute right-0 top-[calc(100%+0.4rem)] z-30 w-[min(20rem,calc(100vw-2rem))] rounded-[var(--radius-md)] border border-line bg-card p-3 shadow-lg"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-sm font-bold">
                <Watch size={14} strokeWidth={1.75} aria-hidden className={syncing ? "animate-spin" : undefined} />
                {deviceName || "Garmin watch"}
              </p>
              <p className="mt-1 text-xs text-muted">
                {statusLabel(connection.status, connection.syncStatus, connection.mode)}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm min-h-9 min-w-9"
              aria-label="Close device details"
              onClick={() => setOpen(false)}
            >
              <X size={14} strokeWidth={1.75} aria-hidden />
            </button>
          </div>

          <dl className="mt-3 grid gap-2 text-sm">
            <Detail label="Last sync" value={syncedLabel(connection.lastSyncAt)} />
            <Detail label="Mode" value={connection.mode === "personal" ? "Personal API" : "OAuth"} />
            {connection.externalAthleteId ? (
              <Detail label="Athlete ID" value={connection.externalAthleteId} />
            ) : null}
            <Detail
              label="Capabilities"
              value={[
                connection.capabilities.healthSync ? "Health" : null,
                connection.capabilities.activitySync ? "Activities" : null,
                connection.capabilities.workoutExport ? "Export" : null,
              ].filter(Boolean).join(" · ") || "—"}
            />
            {connection.lastError ? (
              <Detail label="Last error" value={connection.lastError} danger />
            ) : null}
          </dl>

          <div className="mt-3 flex flex-wrap gap-2">
            <form action={syncGarminAction}>
              <input type="hidden" name="returnTo" value={returnTo} />
              <SyncSubmit className="btn btn-primary btn-sm" showIcon forceSpin={syncing} />
            </form>
            <Link className="btn btn-ghost btn-sm" href="/devices" onClick={() => setOpen(false)}>
              Full details
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Detail({
  label,
  value,
  danger = false,
}: {
  label: string;
  value: string;
  danger?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className={`max-w-[12rem] text-right font-semibold ${danger ? "text-danger" : "text-ink"}`}>{value}</dd>
    </div>
  );
}
