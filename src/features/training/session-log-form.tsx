"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PostWorkoutFeedback, feedbackFromForm } from "@/features/training/post-workout-feedback";
import { sportLabel } from "@/lib/utils";
import { logGenericSession } from "@/server/actions";

export function SessionLogForm({
  workoutId,
  sport,
  title,
  prescribedDurationMin = null,
}: {
  workoutId: string | null;
  sport: string;
  title: string;
  prescribedDurationMin?: number | null;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(formData: FormData) {
    setPending(true);
    setError(null);
    try {
      const feedback = feedbackFromForm(formData);
      await logGenericSession({
        workoutId,
        sport,
        title: String(formData.get("title") || title),
        durationMin: Number(formData.get("durationMin")),
        rpe: Number(formData.get("rpe") || feedback.difficulty || 5),
        notes: String(formData.get("notes") || ""),
        completedAsPlanned: feedback.completedAsPlanned,
        fatigueAfter: feedback.fatigueAfter,
        painReported: feedback.painReported,
        athleteFeedback: feedback.athleteFeedback,
        feeling: feedback.feeling,
        difficultyLabel: feedback.difficultyLabel,
      });
      router.push("/records");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The session was not saved.");
      setPending(false);
    }
  }

  return (
    <form action={submit} className="app-card grid gap-3 p-4">
      <div>
        <p className="eyebrow">{sportLabel(sport)}</p>
        <h2 className="mt-1 text-lg font-bold">Log session</h2>
        <p className="mt-1 text-sm text-muted">
          Record duration and effort. Court and field sports do not use set grids.
        </p>
      </div>
      <label>Title<input name="title" defaultValue={title} required /></label>
      <label>
        Duration (minutes)
        <input
          name="durationMin"
          inputMode="numeric"
          required
          defaultValue={prescribedDurationMin != null ? String(prescribedDurationMin) : "60"}
          min={1}
          max={600}
        />
      </label>
      <label>Perceived effort / RPE<input name="rpe" defaultValue="5" inputMode="decimal" /></label>
      <label>Notes<textarea name="notes" /></label>
      <PostWorkoutFeedback />
      {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
      <button className="btn btn-primary min-h-11" disabled={pending} aria-busy={pending} type="submit">
        {pending ? "Saving…" : "Save session"}
      </button>
    </form>
  );
}
