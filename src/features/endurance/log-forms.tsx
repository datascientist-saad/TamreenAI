"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { TimeFields } from "@/components/time-fields";
import { clockFromParts, parsePaceList } from "@/lib/utils";
import { PostWorkoutFeedback, feedbackFromForm } from "@/features/training/post-workout-feedback";
import { MetricDisclosureControls, useLoggingDetail } from "@/features/endurance/metric-disclosure";
import {
  derivedAvgSpeedKmh,
  derivedPacePer100m,
  derivedPaceSecPerKm,
  type ExperienceTier,
} from "@/services/training/logging-disclosure";
import { logRide, logRun, logSwim } from "@/server/actions";

function useSave() {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return { error, pending, setError, setPending };
}

function numberOrNull(value: FormDataEntryValue | null): number | null {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function durationFrom(formData: FormData): { seconds: number } | { error: string } {
  const parsed = clockFromParts(formData.get("durationHours"), formData.get("durationMinutes"), formData.get("durationSeconds"));
  if (!parsed.ok) return { error: parsed.message };
  if (parsed.seconds == null) return { error: "Enter the duration in hours, minutes, and seconds." };
  return { seconds: parsed.seconds };
}

function intensityToSessionType(intensity: string): string {
  const map: Record<string, string> = {
    recovery: "recovery",
    easy: "easy",
    moderate: "easy",
    tempo: "tempo",
    threshold: "threshold",
    vo2: "vo2",
    race: "race",
    max: "vo2",
  };
  return map[intensity] ?? "easy";
}

function formatPace(seconds: number | null): string {
  if (seconds == null) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function RunForm({
  workoutId,
  title,
  plannedType,
  experience = "intermediate",
  prescribedDistanceM = null,
  prescribedDurationMin = null,
}: {
  workoutId: string | null;
  title: string;
  plannedType?: string;
  experience?: ExperienceTier;
  prescribedDistanceM?: number | null;
  prescribedDurationMin?: number | null;
}) {
  const router = useRouter();
  const state = useSave();
  const detail = useLoggingDetail("running", experience);
  const [distanceM, setDistanceM] = useState(prescribedDistanceM != null ? String(prescribedDistanceM) : "");
  const [durationSeconds, setDurationSeconds] = useState<number | null>(
    prescribedDurationMin != null ? prescribedDurationMin * 60 : null,
  );
  const defaultSessionType = plannedType ? intensityToSessionType(plannedType) : "easy";
  const pace = useMemo(() => derivedPaceSecPerKm(distanceM ? Number(distanceM) : null, durationSeconds), [distanceM, durationSeconds]);

  async function submit(formData: FormData) {
    state.setPending(true);
    state.setError(null);
    const splits = parsePaceList(String(formData.get("splits") || ""));
    if (!splits.ok) {
      state.setError(splits.message);
      state.setPending(false);
      return;
    }
    const duration = durationFrom(formData);
    if ("error" in duration) {
      state.setError(duration.error);
      state.setPending(false);
      return;
    }
    try {
      const feedback = feedbackFromForm(formData);
      const result = await logRun({
        workoutId,
        title: String(formData.get("title") || title),
        sessionType: String(formData.get("sessionType") || defaultSessionType),
        distanceM: Number(formData.get("distanceM")),
        durationSeconds: duration.seconds,
        avgHr: numberOrNull(formData.get("avgHr")),
        hrStart: numberOrNull(formData.get("hrStart")),
        hrEnd: numberOrNull(formData.get("hrEnd")),
        cadence: numberOrNull(formData.get("cadence")),
        elevationM: numberOrNull(formData.get("elevationM")),
        splits: splits.seconds,
        rpe: Number(formData.get("rpe") || feedback.difficulty || 5),
        notes: String(formData.get("notes") || ""),
        completedAsPlanned: feedback.completedAsPlanned,
        fatigueAfter: feedback.fatigueAfter,
        painReported: feedback.painReported,
        athleteFeedback: feedback.athleteFeedback,
      });
      router.push(`/runs/${result.id}`);
    } catch (caught) {
      state.setError(caught instanceof Error ? caught.message : "The run was not saved.");
      state.setPending(false);
    }
  }
  return (
    <form
      action={submit}
      className="grid gap-3"
      onChange={(event) => {
        const form = event.currentTarget;
        const distance = numberOrNull(new FormData(form).get("distanceM"));
        const parsed = clockFromParts(
          new FormData(form).get("durationHours"),
          new FormData(form).get("durationMinutes"),
          new FormData(form).get("durationSeconds"),
        );
        if (distance != null) setDistanceM(String(distance));
        if (parsed.ok && parsed.seconds != null) setDurationSeconds(parsed.seconds);
      }}
    >
      {workoutId ? (
        <p className="rounded-2xl bg-maroon/10 px-4 py-3 text-sm">
          Linked to your prescribed workout. Confirm what you did — optional metrics stay blank when unknown.
        </p>
      ) : null}
      <label>Title<input name="title" defaultValue={title} required /></label>
      <label>Type
        <select name="sessionType" defaultValue={defaultSessionType}>
          {["easy", "recovery", "long", "tempo", "threshold", "intervals", "vo2", "race", "brick"].map((type) => <option key={type}>{type}</option>)}
        </select>
      </label>
      <label>Distance (metres)<input name="distanceM" inputMode="decimal" required defaultValue={distanceM} /></label>
      <TimeFields
        name="duration"
        legend="Duration"
        hours={prescribedDurationMin != null ? String(Math.floor(prescribedDurationMin / 60)) : undefined}
        minutes={prescribedDurationMin != null ? String(prescribedDurationMin % 60) : undefined}
      />
      {detail.visible("avg_pace") ? (
        <p className="caption">Average pace {formatPace(pace)} /km (calculated from distance and duration)</p>
      ) : null}
      <label>Perceived effort / RPE<input name="rpe" defaultValue="5" inputMode="decimal" /></label>
      <MetricDisclosureControls detail={detail} />
      {detail.visible("avg_hr") ? <label>Average heart rate<input name="avgHr" inputMode="numeric" /></label> : null}
      {detail.visible("max_hr") || detail.expanded ? (
        <>
          <label>Heart rate at start<input name="hrStart" inputMode="numeric" /></label>
          <label>Heart rate at finish<input name="hrEnd" inputMode="numeric" /></label>
        </>
      ) : null}
      {detail.visible("cadence") ? <label>Cadence<input name="cadence" inputMode="numeric" /></label> : null}
      {detail.visible("elevation") ? <label>Elevation (m)<input name="elevationM" inputMode="decimal" /></label> : null}
      {detail.visible("splits") ? <label>Splits, minutes:seconds per km<input name="splits" placeholder="5:30, 5:28, 5:35" /></label> : null}
      {detail.visible("notes") ? <label>Notes<textarea name="notes" /></label> : <input type="hidden" name="notes" value="" />}
      <PostWorkoutFeedback />
      {state.error ? <p className="text-sm text-live" role="alert">{state.error}</p> : null}
      <button className="btn btn-primary min-h-11" disabled={state.pending} aria-busy={state.pending} type="submit">{state.pending ? "Saving…" : "Save run"}</button>
    </form>
  );
}

export function RideForm({
  workoutId,
  title,
  experience = "intermediate",
  prescribedDistanceM = null,
  prescribedDurationMin = null,
}: {
  workoutId: string | null;
  title: string;
  experience?: ExperienceTier;
  prescribedDistanceM?: number | null;
  prescribedDurationMin?: number | null;
}) {
  const router = useRouter();
  const state = useSave();
  const detail = useLoggingDetail("cycling", experience);
  const [distanceM, setDistanceM] = useState(prescribedDistanceM != null ? String(prescribedDistanceM) : "");
  const [durationSeconds, setDurationSeconds] = useState<number | null>(
    prescribedDurationMin != null ? prescribedDurationMin * 60 : null,
  );
  const speed = useMemo(() => derivedAvgSpeedKmh(distanceM ? Number(distanceM) : null, durationSeconds), [distanceM, durationSeconds]);

  async function submit(formData: FormData) {
    state.setPending(true);
    state.setError(null);
    const duration = durationFrom(formData);
    if ("error" in duration) {
      state.setError(duration.error);
      state.setPending(false);
      return;
    }
    try {
      const feedback = feedbackFromForm(formData);
      await logRide({
        workoutId,
        title: String(formData.get("title") || title),
        sessionType: String(formData.get("sessionType") || "endurance"),
        distanceM: Number(formData.get("distanceM")),
        durationSeconds: duration.seconds,
        avgPower: numberOrNull(formData.get("avgPower")),
        normalizedPower: numberOrNull(formData.get("normalizedPower")),
        ftp: numberOrNull(formData.get("ftp")),
        cadence: numberOrNull(formData.get("cadence")),
        avgHr: numberOrNull(formData.get("avgHr")),
        elevationM: numberOrNull(formData.get("elevationM")),
        rpe: Number(formData.get("rpe") || feedback.difficulty || 5),
        notes: [
          String(formData.get("notes") || ""),
          feedback.athleteFeedback ? `Feedback: ${feedback.athleteFeedback}` : "",
          feedback.painReported ? "Pain or discomfort reported after the session." : "",
          `Completed as planned: ${feedback.completedAsPlanned ? "yes" : "no"}`,
          feedback.fatigueAfter != null ? `Fatigue after: ${feedback.fatigueAfter}/5` : "",
        ].filter(Boolean).join("\n"),
      });
      router.push("/analytics?metric=cycling");
      router.refresh();
    } catch (caught) {
      state.setError(caught instanceof Error ? caught.message : "The ride was not saved.");
      state.setPending(false);
    }
  }
  return (
    <form
      action={submit}
      className="grid gap-3"
      onChange={(event) => {
        const form = event.currentTarget;
        const data = new FormData(form);
        const distance = numberOrNull(data.get("distanceM"));
        const parsed = clockFromParts(data.get("durationHours"), data.get("durationMinutes"), data.get("durationSeconds"));
        if (distance != null) setDistanceM(String(distance));
        if (parsed.ok && parsed.seconds != null) setDurationSeconds(parsed.seconds);
      }}
    >
      {workoutId ? (
        <p className="rounded-2xl bg-maroon/10 px-4 py-3 text-sm">
          Linked to your prescribed ride. Advanced power metrics stay optional.
        </p>
      ) : null}
      <label>Title<input name="title" defaultValue={title} required /></label>
      <label>Type
        <select name="sessionType" defaultValue="endurance">
          {["endurance", "tempo", "sweet_spot", "threshold", "vo2", "recovery", "brick"].map((type) => <option key={type}>{type}</option>)}
        </select>
      </label>
      <label>Distance (metres)<input name="distanceM" inputMode="decimal" required defaultValue={distanceM} /></label>
      <TimeFields
        name="duration"
        legend="Duration"
        hours={prescribedDurationMin != null ? String(Math.floor(prescribedDurationMin / 60)) : undefined}
        minutes={prescribedDurationMin != null ? String(prescribedDurationMin % 60) : undefined}
      />
      {detail.visible("avg_speed") ? <p className="caption">Average speed {speed == null ? "—" : `${speed} km/h`} (from distance and duration)</p> : null}
      <label>Perceived effort / RPE<input name="rpe" defaultValue="5" /></label>
      <MetricDisclosureControls detail={detail} />
      {detail.visible("avg_power") ? <label>Average power<input name="avgPower" inputMode="numeric" /></label> : null}
      {detail.visible("normalized_power") ? <label>Normalized power<input name="normalizedPower" inputMode="numeric" /></label> : null}
      {detail.visible("intensity_factor") || detail.visible("tss") ? <label>FTP (watts)<input name="ftp" inputMode="numeric" /></label> : null}
      {detail.visible("cadence") ? <label>Cadence<input name="cadence" inputMode="numeric" /></label> : null}
      {detail.visible("avg_hr") ? <label>Heart rate<input name="avgHr" inputMode="numeric" /></label> : null}
      {detail.visible("elevation") ? <label>Elevation (m)<input name="elevationM" inputMode="decimal" /></label> : null}
      {detail.visible("notes") ? <label>Notes<textarea name="notes" /></label> : <input type="hidden" name="notes" value="" />}
      <PostWorkoutFeedback />
      {state.error ? <p className="text-sm text-live" role="alert">{state.error}</p> : null}
      <button className="btn btn-primary min-h-11" disabled={state.pending} aria-busy={state.pending} type="submit">{state.pending ? "Saving…" : "Save ride"}</button>
    </form>
  );
}

export function SwimForm({
  workoutId,
  title,
  experience = "intermediate",
  prescribedDistanceM = null,
  prescribedDurationMin = null,
}: {
  workoutId: string | null;
  title: string;
  experience?: ExperienceTier;
  prescribedDistanceM?: number | null;
  prescribedDurationMin?: number | null;
}) {
  const router = useRouter();
  const state = useSave();
  const detail = useLoggingDetail("swimming", experience);
  const [distanceM, setDistanceM] = useState(prescribedDistanceM != null ? String(prescribedDistanceM) : "");
  const [durationSeconds, setDurationSeconds] = useState<number | null>(
    prescribedDurationMin != null ? prescribedDurationMin * 60 : null,
  );
  const pace100 = useMemo(() => derivedPacePer100m(distanceM ? Number(distanceM) : null, durationSeconds), [distanceM, durationSeconds]);

  async function submit(formData: FormData) {
    state.setPending(true);
    state.setError(null);
    const duration = durationFrom(formData);
    if ("error" in duration) {
      state.setError(duration.error);
      state.setPending(false);
      return;
    }
    try {
      const feedback = feedbackFromForm(formData);
      await logSwim({
        workoutId,
        title: String(formData.get("title") || title),
        sessionType: String(formData.get("sessionType") || "endurance"),
        distanceM: Number(formData.get("distanceM")),
        durationSeconds: duration.seconds,
        laps: numberOrNull(formData.get("laps")),
        strokeRate: numberOrNull(formData.get("strokeRate")),
        strokeCount: numberOrNull(formData.get("strokeCount")),
        swolf: numberOrNull(formData.get("swolf")),
        rpe: Number(formData.get("rpe") || feedback.difficulty || 5),
        notes: [
          String(formData.get("notes") || ""),
          feedback.athleteFeedback ? `Feedback: ${feedback.athleteFeedback}` : "",
          feedback.painReported ? "Pain or discomfort reported after the session." : "",
          `Completed as planned: ${feedback.completedAsPlanned ? "yes" : "no"}`,
          feedback.fatigueAfter != null ? `Fatigue after: ${feedback.fatigueAfter}/5` : "",
        ].filter(Boolean).join("\n"),
      });
      router.push("/analytics?metric=swimming");
      router.refresh();
    } catch (caught) {
      state.setError(caught instanceof Error ? caught.message : "The swim was not saved.");
      state.setPending(false);
    }
  }
  return (
    <form
      action={submit}
      className="grid gap-3"
      onChange={(event) => {
        const form = event.currentTarget;
        const data = new FormData(form);
        const distance = numberOrNull(data.get("distanceM"));
        const parsed = clockFromParts(data.get("durationHours"), data.get("durationMinutes"), data.get("durationSeconds"));
        if (distance != null) setDistanceM(String(distance));
        if (parsed.ok && parsed.seconds != null) setDurationSeconds(parsed.seconds);
      }}
    >
      {workoutId ? (
        <p className="rounded-2xl bg-maroon/10 px-4 py-3 text-sm">
          Linked to your prescribed swim. Pool and stroke details stay optional.
        </p>
      ) : null}
      <label>Title<input name="title" defaultValue={title} required /></label>
      <label>Type
        <select name="sessionType" defaultValue="endurance">
          {["technique", "endurance", "threshold", "speed", "open_water"].map((type) => <option key={type}>{type}</option>)}
        </select>
      </label>
      <label>Distance (metres)<input name="distanceM" inputMode="decimal" required defaultValue={distanceM} /></label>
      <TimeFields
        name="duration"
        legend="Duration"
        hours={prescribedDurationMin != null ? String(Math.floor(prescribedDurationMin / 60)) : undefined}
        minutes={prescribedDurationMin != null ? String(prescribedDurationMin % 60) : undefined}
      />
      {detail.visible("pace_per_100") ? <p className="caption">Pace /100 m {formatPace(pace100)} (from distance and duration)</p> : null}
      <label>Perceived effort / RPE<input name="rpe" defaultValue="5" /></label>
      <MetricDisclosureControls detail={detail} />
      {detail.visible("stroke_type") ? null : null}
      {detail.visible("lap_count") ? <label>Laps<input name="laps" inputMode="numeric" /></label> : null}
      {detail.visible("stroke_rate") ? <label>Stroke rate<input name="strokeRate" inputMode="numeric" /></label> : null}
      {detail.visible("stroke_count") ? <label>Stroke count<input name="strokeCount" inputMode="numeric" /></label> : null}
      {detail.visible("swolf") ? <label>SWOLF<input name="swolf" inputMode="decimal" /></label> : null}
      {detail.visible("notes") ? <label>Notes<textarea name="notes" /></label> : <input type="hidden" name="notes" value="" />}
      <PostWorkoutFeedback />
      {state.error ? <p className="text-sm text-live" role="alert">{state.error}</p> : null}
      <button className="btn btn-primary min-h-11" disabled={state.pending} aria-busy={state.pending} type="submit">{state.pending ? "Saving…" : "Save swim"}</button>
    </form>
  );
}
