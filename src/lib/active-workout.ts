/** Client-side draft for an in-progress strength session. */

const STORAGE_KEY = "tamreen-active-workout";

export type ActiveWorkoutDraft = {
  workoutId: string;
  title: string;
  sport?: string;
  activeIndex: number;
  sets: Array<{
    exerciseName: string;
    exerciseId: string | null;
    reps: number;
    weightKg: number;
    rpe: number | null;
    rir: number | null;
    restSeconds: number | null;
    tempo: string | null;
    warmup: boolean;
    notes: string;
  }>;
  updatedAt: string;
};

/** Cached parse so useSyncExternalStore getSnapshot stays referentially stable. */
let cachedRaw: string | null | undefined;
let cachedDraft: ActiveWorkoutDraft | null = null;

function invalidateCache() {
  cachedRaw = undefined;
  cachedDraft = null;
}

function cacheDraft(raw: string | null, draft: ActiveWorkoutDraft | null) {
  cachedRaw = raw;
  cachedDraft = draft;
  return draft;
}

export function readActiveWorkout(): ActiveWorkoutDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === cachedRaw) return cachedDraft;
    if (!raw) return cacheDraft(null, null);
    const parsed = JSON.parse(raw) as ActiveWorkoutDraft;
    if (!parsed?.workoutId || !Array.isArray(parsed.sets)) return cacheDraft(raw, null);
    return cacheDraft(raw, parsed);
  } catch {
    invalidateCache();
    return null;
  }
}

export function writeActiveWorkout(draft: ActiveWorkoutDraft): void {
  if (typeof window === "undefined") return;
  try {
    const next: ActiveWorkoutDraft = { ...draft, updatedAt: new Date().toISOString() };
    const raw = JSON.stringify(next);
    window.localStorage.setItem(STORAGE_KEY, raw);
    cacheDraft(raw, next);
  } catch {
    // Ignore quota / private mode failures.
    invalidateCache();
  }
}

export function clearActiveWorkout(workoutId?: string): void {
  if (typeof window === "undefined") return;
  try {
    if (!workoutId) {
      window.localStorage.removeItem(STORAGE_KEY);
      invalidateCache();
      return;
    }
    const current = readActiveWorkout();
    if (!current || current.workoutId === workoutId) {
      window.localStorage.removeItem(STORAGE_KEY);
      invalidateCache();
    }
  } catch {
    invalidateCache();
  }
}

/** Snapshot for useSyncExternalStore — same reference until the draft changes. */
export function getActiveWorkoutSnapshot(): ActiveWorkoutDraft | null {
  const draft = readActiveWorkout();
  return draft && draft.sets.length > 0 ? draft : null;
}

export function getActiveWorkoutServerSnapshot(): ActiveWorkoutDraft | null {
  return null;
}

export function activeWorkoutHref(draft: ActiveWorkoutDraft): string {
  return `/train/${draft.workoutId}`;
}

/** Test helper — clears module cache between cases. */
export function resetActiveWorkoutCacheForTests() {
  invalidateCache();
}
