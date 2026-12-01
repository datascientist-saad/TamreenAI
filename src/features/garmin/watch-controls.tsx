"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { createPortal, useFormStatus } from "react-dom";
import { Watch, X } from "lucide-react";
import { syncGarminAction } from "@/server/garmin-actions";
import type { GarminSnapshot } from "@/services/wearables/garmin-load";

const emptySubscribe = () => () => {};
function useIsClient() {
  return useSyncExternalStore(emptySubscribe, () => true, () => false);
}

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
  const [open, setOpen] = useState(false);
  const isClient = useIsClient();
  const connection = snapshot?.connection;
  const linked = Boolean(
    connection
    && (connection.status === "connected" || connection.status === "error" || connection.status === "pending"),
  );
  const syncing = connection?.syncStatus === "syncing";
  const deviceName = snapshot?.deviceName ?? null;

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const panel = open && linked && connection && isClient
    ? createPortal(
      <div className="fixed inset-0 z-[80] flex items-end justify-center p-3 sm:items-center sm:p-4">
        <button
          type="button"
          className="absolute inset-0 bg-black/55"
          aria-label="Close device details"
          onClick={() => setOpen(false)}
        />
        <div
          id={panelId}
          role="dialog"
          aria-modal="true"
          aria-label="Garmin device details"
          className="relative z-10 w-full max-w-md rounded-[var(--radius-lg)] border border-line bg-card p-4 shadow-lg safe-bottom-sheet sm:max-w-sm sm:p-3"
        >
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line sm:hidden" aria-hidden />
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-sm font-bold">
                <Watch size={14} strokeWidth={1.75} aria-hidden className={syncing ? "animate-spin" : undefined} />
                <span className="truncate">{deviceName || "Garmin watch"}</span>
              </p>
              <p className="mt-1 text-xs text-muted">
                {statusLabel(connection.status, connection.syncStatus, connection.mode)}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm min-h-11 min-w-11 shrink-0"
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

          <div className="mt-4 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
            <form action={syncGarminAction} className="min-w-0 sm:contents">
              <input type="hidden" name="returnTo" value={returnTo} />
              <SyncSubmit className="btn btn-primary w-full sm:w-auto" showIcon forceSpin={syncing} />
            </form>
            <Link
              className="btn btn-ghost w-full sm:w-auto"
              href="/devices"
              onClick={() => setOpen(false)}
            >
              Full details
            </Link>
          </div>
        </div>
      </div>,
      document.body,
    )
    : null;

  return (
    <div className="relative flex shrink-0 items-center gap-1">
      <button
        type="button"
        className="btn btn-ghost btn-sm min-h-11 min-w-11"
        aria-label={linked ? "Garmin device details" : "Connect Garmin"}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-haspopup="dialog"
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

      {panel}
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
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className={`min-w-0 break-words text-right font-semibold ${danger ? "text-danger" : "text-ink"}`}>{value}</dd>
    </div>
  );
}
