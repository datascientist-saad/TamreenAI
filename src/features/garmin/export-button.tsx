import { cancelGarminExportAction, exportWorkoutToGarminAction } from "@/server/garmin-actions";

export function GarminExportButton({
  workoutId,
  status,
  enabled,
}: {
  workoutId: string;
  status?: string | null;
  enabled: boolean;
}) {
  if (!enabled) {
    return (
      <p className="text-xs text-muted">
        Send to Garmin unlocks when Training API export is enabled and Garmin is connected.
      </p>
    );
  }

  const label =
    status === "published" || status === "awaiting_device" ? "Update on Garmin"
    : status === "publishing" ? "Publishing…"
    : status === "failed" ? "Retry Garmin export"
    : "Send to Garmin";

  return (
    <div className="flex flex-wrap gap-2">
      <form action={exportWorkoutToGarminAction}>
        <input type="hidden" name="workoutId" value={workoutId} />
        <button className="btn btn-ghost btn-sm" type="submit">{label}</button>
      </form>
      {status === "published" || status === "awaiting_device" || status === "updated" ? (
        <form action={cancelGarminExportAction}>
          <input type="hidden" name="workoutId" value={workoutId} />
          <button className="btn btn-ghost btn-sm" type="submit">Cancel export</button>
        </form>
      ) : null}
      {status ? <span className="caption self-center">Garmin: {status.replaceAll("_", " ")}</span> : null}
    </div>
  );
}
