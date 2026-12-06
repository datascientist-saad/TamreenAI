"use client";

import { startTransition, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Plus, Timer } from "lucide-react";
import { clearActiveWorkout, readActiveWorkout, writeActiveWorkout } from "@/lib/active-workout";
import { displayToKg, kgToDisplay, kgToInputValue } from "@/lib/utils";
import { isMetricVisible, type DetailLevel, type ExperienceTier } from "@/services/training/logging-disclosure";
import { PostWorkoutFeedback, feedbackFromForm } from "@/features/training/post-workout-feedback";
import { logStrength } from "@/server/actions";

export interface LoggerExercise {
  id: string | null;
  name: string;
  sets: number;
  reps: string | null;
  why: string | null;
  last: { weightKg: number; reps: number } | null;
  /** Prescribed weight suggestion when available (kg). */
  prescribedWeightKg?: number | null;
}

interface DraftSet {
  exerciseName: string;
  exerciseId: string | null;
  setNumber: number;
  reps: number;
  weightKg: number;
  rpe: number | null;
  rir: number | null;
  restSeconds: number | null;
  tempo: string | null;
  warmup: boolean;
  notes: string;
  confirmed: boolean;
}

function parseRepTarget(reps: string | null | undefined): number {
  const match = String(reps ?? "").match(/(\d+)/);
  return match ? Number(match[1]) : 8;
}

function buildPrefillSets(exercises: LoggerExercise[]): DraftSet[] {
  const rows: DraftSet[] = [];
  for (const exercise of exercises) {
    const targetReps = parseRepTarget(exercise.reps);
    const setCount = Number.isFinite(exercise.sets) && exercise.sets > 0 ? Math.floor(exercise.sets) : 1;
    const weight = exercise.prescribedWeightKg
      ?? exercise.last?.weightKg
      ?? (exercise.last ? Math.round((exercise.last.weightKg * 1.025) / 2.5) * 2.5 : 0);
    for (let setNumber = 1; setNumber <= setCount; setNumber += 1) {
      rows.push({
        exerciseName: exercise.name,
        exerciseId: exercise.id,
        setNumber,
        reps: exercise.last?.reps ?? targetReps,
        weightKg: weight,
        rpe: null,
        rir: null,
        restSeconds: null,
        tempo: null,
        warmup: false,
        notes: "",
        confirmed: false,
      });
    }
  }
  return rows;
}

function parseWeightDraft(raw: string, unit: "kg" | "lb"): number | null {
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed === "." || trimmed === "-") return null;
  const display = Number(trimmed);
  if (!Number.isFinite(display) || display < 0) return null;
  return Math.round(displayToKg(display, unit) * 10) / 10;
}

function parseRepsDraft(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const reps = Number(trimmed);
  if (!Number.isFinite(reps) || reps <= 0) return null;
  return Math.floor(reps);
}

export function StrengthLogger({
  workoutId,
  title,
  exercises,
  weightUnit,
  mode = "start",
  experience = "intermediate",
  detailOverride = null,
}: {
  workoutId: string | null;
  title: string;
  exercises: LoggerExercise[];
  weightUnit: "kg" | "lb";
  mode?: "start" | "log" | "finish";
  experience?: ExperienceTier;
  detailOverride?: DetailLevel | null;
}) {
  const router = useRouter();
  const [activeIndex, setActiveIndex] = useState(0);
  const [sets, setSets] = useState<DraftSet[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [finishing, setFinishing] = useState(mode === "log" || mode === "finish");
  const [expandedMetrics, setExpandedMetrics] = useState(false);
  const [restFor, setRestFor] = useState<number | null>(null);
  const [weightDrafts, setWeightDrafts] = useState<Record<number, string>>({});
  const [repsDrafts, setRepsDrafts] = useState<Record<number, string>>({});

  const showAdvanced = (metric: "rpe" | "rir" | "rest" | "tempo" | "notes") =>
    isMetricVisible("strength", metric, experience, { override: detailOverride, expanded: expandedMetrics });

  useEffect(() => {
    let cancelled = false;
    const frame = window.requestAnimationFrame(() => {
      if (cancelled) return;
      startTransition(() => {
        if (workoutId) {
          const draft = readActiveWorkout();
          if (draft && draft.workoutId === workoutId && draft.sets.length) {
            setSets(draft.sets.map((set, index) => ({
              exerciseName: set.exerciseName,
              exerciseId: set.exerciseId,
              setNumber: index + 1,
              reps: set.reps,
              weightKg: set.weightKg,
              rpe: set.rpe,
              rir: set.rir,
              restSeconds: set.restSeconds,
              tempo: set.tempo,
              warmup: set.warmup,
              notes: set.notes,
              confirmed: true,
            })));
            setActiveIndex(Math.min(draft.activeIndex, Math.max(0, exercises.length - 1)));
            setReady(true);
            return;
          }
        }
        setSets(buildPrefillSets(exercises));
        setReady(true);
      });
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
  // Depend on length/identity stamp — not the array reference — to avoid remount loops.
  }, [workoutId, exercises.length]);

  useEffect(() => {
    if (!ready || !workoutId) return;
    const confirmed = sets.filter((set) => set.confirmed);
    if (confirmed.length === 0) {
      clearActiveWorkout(workoutId);
      window.dispatchEvent(new Event("tamreen-active-workout"));
      return;
    }
    writeActiveWorkout({
      workoutId,
      title,
      activeIndex,
      sets: confirmed.map(({ exerciseName, exerciseId, reps, weightKg, rpe, rir, restSeconds, tempo, warmup, notes }) => ({
        exerciseName,
        exerciseId,
        reps,
        weightKg,
        rpe,
        rir,
        restSeconds,
        tempo,
        warmup,
        notes,
      })),
      updatedAt: new Date().toISOString(),
    });
    window.dispatchEvent(new Event("tamreen-active-workout"));
  }, [activeIndex, ready, sets, title, workoutId]);

  useEffect(() => {
    if (restFor == null || restFor <= 0) return;
    const timer = window.setTimeout(() => setRestFor((value) => (value == null ? null : value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [restFor]);

  const volume = useMemo(
    () => sets.reduce((sum, set) => sum + (set.warmup || !set.confirmed ? 0 : set.reps * set.weightKg), 0),
    [sets],
  );
  const active = exercises[activeIndex] ?? exercises[0];
  const activeSets = sets.filter((set) => set.exerciseName === active?.name);
  const doneForActive = activeSets.filter((set) => set.confirmed && !set.warmup).length;

  function updateSet(indexInAll: number, patch: Partial<DraftSet>) {
    setSets((current) => {
      const next = current.map((set, index) => (index === indexInAll ? { ...set, ...patch } : set));
      const changed = next[indexInAll];
      if (!changed || !patch.confirmed) return next;
      // Copy confirmed weight/reps forward to subsequent unconfirmed sets of the same exercise.
      return next.map((set, index) => {
        if (index <= indexInAll) return set;
        if (set.exerciseName !== changed.exerciseName || set.confirmed || set.warmup) return set;
        return {
          ...set,
          weightKg: changed.weightKg,
          reps: changed.reps,
        };
      });
    });
  }

  function confirmAsPrescribed() {
    setSets((current) => current.map((set) => ({ ...set, confirmed: true })));
    setWeightDrafts({});
    setRepsDrafts({});
    setFinishing(true);
  }

  function addSetForActive() {
    if (!active) return;
    setSets((current) => {
      const existing = current.filter((set) => set.exerciseName === active.name);
      const last = existing[existing.length - 1];
      return [
        ...current,
        {
          exerciseName: active.name,
          exerciseId: active.id,
          setNumber: existing.length + 1,
          reps: last?.reps ?? parseRepTarget(active.reps),
          weightKg: last?.weightKg ?? active.last?.weightKg ?? 0,
          rpe: null,
          rir: null,
          restSeconds: null,
          tempo: null,
          warmup: false,
          notes: "",
          confirmed: false,
        },
      ];
    });
  }

  async function save(formData: FormData) {
    setPending(true);
    setError(null);
    const confirmed = sets.filter((set) => set.confirmed);
    if (!confirmed.length) {
      setError("Confirm at least one set before saving.");
      setPending(false);
      return;
    }
    try {
      const feedback = feedbackFromForm(formData);
      const result = await logStrength({
        workoutId,
        title,
        rpe: Number(formData.get("sessionRpe") || feedback.difficulty || 7),
        fatigue: Number(formData.get("fatigue") || 5),
        notes: String(formData.get("sessionNotes") || ""),
        sets: confirmed.map(({ exerciseName, exerciseId, reps, weightKg, rpe, rir, restSeconds, tempo, warmup, notes }) => ({
          exerciseName,
          exerciseId,
          reps,
          weightKg,
          rpe,
          rir,
          restSeconds,
          tempo,
          warmup,
          notes,
        })),
        completedAsPlanned: feedback.completedAsPlanned,
        fatigueAfter: feedback.fatigueAfter,
        painReported: feedback.painReported,
        athleteFeedback: feedback.athleteFeedback,
        feeling: feedback.feeling,
        difficultyLabel: feedback.difficultyLabel,
        sorenessAreas: feedback.sorenessAreas,
        painAreas: feedback.painAreas,
      });
      if (!result.ok) {
        setError(result.message);
        setPending(false);
        return;
      }
      if (workoutId) clearActiveWorkout(workoutId);
      window.dispatchEvent(new Event("tamreen-active-workout"));
      router.push("/records");
      router.refresh();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "";
      setError(
        message && !message.includes("Minified React error") && !message.includes("Server Components render")
          ? message
          : "The session was not saved. If it already appears in Records, it was stored.",
      );
      setPending(false);
    }
  }

  if (!active) return null;

  return (
    <div className="grid gap-4">
      {mode === "log" ? (
        <div className="app-card grid gap-3 p-4">
          <h2 className="text-lg font-bold">Log prescribed workout</h2>
          <p className="text-sm text-muted">
            Exercises are loaded from your plan. Confirm as prescribed, or edit only what changed. Prescribed targets stay separate from what you log.
          </p>
          <button className="btn btn-primary min-h-11" type="button" onClick={confirmAsPrescribed}>
            Completed as prescribed
          </button>
        </div>
      ) : null}

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {exercises.map((exercise, index) => {
          const logged = sets.some((set) => set.exerciseName === exercise.name && set.confirmed && !set.warmup);
          return (
            <button
              key={exercise.name}
              type="button"
              onClick={() => setActiveIndex(index)}
              className={index === activeIndex ? "btn btn-primary btn-sm shrink-0 min-h-11" : "btn btn-ghost btn-sm shrink-0 min-h-11"}
            >
              {logged ? <Check size={14} strokeWidth={2} aria-hidden /> : null}
              {index + 1}. {exercise.name}
            </button>
          );
        })}
      </div>

      <article className="app-card grid gap-3 p-4">
        <div>
          <p className="eyebrow">Current exercise</p>
          <h2 className="mt-1 text-xl font-bold">{active.name}</h2>
          <p className="metric mt-1 text-sm text-muted">
            Prescribed {active.sets || "—"} × {active.reps || "—"}
            {active.prescribedWeightKg != null ? ` @ ${kgToDisplay(active.prescribedWeightKg, weightUnit)}` : ""}
            {active.last ? ` · Previous ${kgToDisplay(active.last.weightKg, weightUnit)} × ${active.last.reps}` : ""}
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-[var(--radius-sm)] bg-elevated px-3 py-2 text-sm">
          <Timer size={16} className="text-maroon" strokeWidth={1.75} aria-hidden />
          <span className="font-semibold">{doneForActive}/{active.sets || activeSets.length} working sets confirmed</span>
          {restFor != null && restFor > 0 ? <span className="ml-auto metric">Rest {restFor}s</span> : null}
        </div>

        <ul className="grid gap-2">
          {activeSets.map((set) => {
            const indexInAll = sets.findIndex((row) => row === set);
            const weightValue = weightDrafts[indexInAll] ?? kgToInputValue(set.weightKg, weightUnit);
            const repsValue = repsDrafts[indexInAll] ?? String(set.reps);
            return (
              <li
                key={`${set.exerciseName}-${set.setNumber}-${indexInAll}`}
                className={`grid gap-2 rounded-[var(--radius-sm)] border border-line p-3 ${set.confirmed ? "bg-success-soft/40" : "bg-paper"}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold">{set.warmup ? "Warm-up" : `Set ${set.setNumber}`}</p>
                  <p className="caption">
                    Prev {active.last ? `${kgToInputValue(active.last.weightKg, weightUnit)} × ${active.last.reps}` : "—"}
                  </p>
                </div>
                <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                  <label className="grid gap-1 text-xs font-semibold text-muted">
                    Weight ({weightUnit})
                    <input
                      className="min-h-11 w-full"
                      inputMode="decimal"
                      aria-label={`Weight for set ${set.setNumber}`}
                      value={weightValue}
                      onChange={(event) => {
                        const raw = event.target.value;
                        if (raw !== "" && !/^\d*\.?\d*$/.test(raw)) return;
                        setWeightDrafts((current) => ({ ...current, [indexInAll]: raw }));
                        const parsed = parseWeightDraft(raw, weightUnit);
                        if (parsed == null) return;
                        updateSet(indexInAll, { weightKg: parsed, confirmed: false });
                      }}
                      onBlur={() => {
                        setWeightDrafts((current) => {
                          const next = { ...current };
                          delete next[indexInAll];
                          return next;
                        });
                      }}
                    />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold text-muted">
                    Reps
                    <input
                      className="min-h-11 w-full"
                      inputMode="numeric"
                      aria-label={`Reps for set ${set.setNumber}`}
                      value={repsValue}
                      onChange={(event) => {
                        const raw = event.target.value;
                        if (raw !== "" && !/^\d*$/.test(raw)) return;
                        setRepsDrafts((current) => ({ ...current, [indexInAll]: raw }));
                        const parsed = parseRepsDraft(raw);
                        if (parsed == null) return;
                        updateSet(indexInAll, { reps: parsed, confirmed: false });
                      }}
                      onBlur={() => {
                        setRepsDrafts((current) => {
                          const next = { ...current };
                          delete next[indexInAll];
                          return next;
                        });
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className={cnToggle(set.confirmed)}
                    aria-pressed={set.confirmed}
                    aria-label={set.confirmed ? `Unconfirm set ${set.setNumber}` : `Confirm set ${set.setNumber}`}
                    onClick={() => {
                      const next = !set.confirmed;
                      updateSet(indexInAll, { confirmed: next });
                      if (next) setRestFor(set.restSeconds ?? 90);
                    }}
                  >
                    <Check size={16} strokeWidth={2} aria-hidden />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>

        {showAdvanced("rpe") || showAdvanced("rest") ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {showAdvanced("rpe") ? (
              <label>RPE (optional)
                <input
                  inputMode="decimal"
                  placeholder="1–10"
                  onChange={(event) => {
                    const value = event.target.value ? Number(event.target.value) : null;
                    const lastUnconfirmed = [...activeSets].reverse().find((set) => !set.confirmed) ?? activeSets[activeSets.length - 1];
                    if (!lastUnconfirmed) return;
                    updateSet(sets.indexOf(lastUnconfirmed), { rpe: value });
                  }}
                />
              </label>
            ) : null}
            {showAdvanced("rest") ? (
              <label>Rest timer (sec)
                <input
                  inputMode="numeric"
                  defaultValue="90"
                  onChange={(event) => {
                    const value = event.target.value ? Number(event.target.value) : 90;
                    const last = activeSets[activeSets.length - 1];
                    if (!last) return;
                    updateSet(sets.indexOf(last), { restSeconds: value });
                  }}
                />
              </label>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <button className="btn btn-ghost min-h-11" type="button" onClick={addSetForActive}>
            <Plus size={16} strokeWidth={1.75} aria-hidden />
            Add set
          </button>
          <button
            className="btn btn-ghost min-h-11"
            type="button"
            onClick={() => setExpandedMetrics((value) => !value)}
          >
            {expandedMetrics ? "Hide extra metrics" : "More metrics"}
          </button>
        </div>

        {active.why ? (
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-muted">Coach note</summary>
            <p className="mt-1 text-sm text-muted">{active.why}</p>
          </details>
        ) : null}
      </article>

      <p className="caption">
        Working volume {Math.round(volume)} kg. Suggested values are not saved as actual until you confirm a set.
      </p>

      {!finishing ? (
        <div className="flex flex-wrap gap-2">
          <button
            className="btn btn-ghost min-h-11"
            type="button"
            disabled={!sets.some((set) => set.confirmed)}
            onClick={() => setFinishing(true)}
          >
            Finish session
          </button>
          {sets.some((set) => set.confirmed) ? (
            <button
              className="btn btn-ghost min-h-11"
              type="button"
              onClick={() => {
                if (!window.confirm("Discard this in-progress workout? Confirmed sets will be cleared locally.")) return;
                setSets(buildPrefillSets(exercises));
                setWeightDrafts({});
                setRepsDrafts({});
                setActiveIndex(0);
                if (workoutId) clearActiveWorkout(workoutId);
                window.dispatchEvent(new Event("tamreen-active-workout"));
              }}
            >
              Discard session
            </button>
          ) : null}
        </div>
      ) : (
        <form action={save} className="app-card grid gap-3 p-4">
          <h3 className="section-title">Finish {title}</h3>
          <label>Session RPE<input name="sessionRpe" defaultValue="7" inputMode="decimal" /></label>
          <label>Fatigue (1–10)<input name="fatigue" defaultValue="5" inputMode="decimal" /></label>
          <label>Notes<textarea name="sessionNotes" /></label>
          <PostWorkoutFeedback />
          {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary min-h-11" disabled={pending || !sets.some((set) => set.confirmed)} aria-busy={pending} type="submit">
              {pending ? "Saving…" : "Save session"}
            </button>
            <button className="btn btn-ghost min-h-11" type="button" onClick={() => setFinishing(false)}>Keep logging</button>
          </div>
        </form>
      )}
    </div>
  );
}

function cnToggle(on: boolean) {
  return on
    ? "grid h-11 w-11 place-items-center rounded-full bg-success text-white"
    : "grid h-11 w-11 place-items-center rounded-full border border-line bg-elevated text-muted";
}
