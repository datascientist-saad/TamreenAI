import { withReturnTo } from "@/lib/navigation";

export type WorkoutActionStatus = "planned" | "in_progress" | "completed" | "skipped" | "missed" | "moved" | string | null | undefined;

export type WorkoutActionLinks = {
  startHref: string | null;
  logHref: string | null;
  resumeHref: string | null;
  viewHref: string | null;
  continueHref: string | null;
  primaryLabel: string;
  primaryHref: string;
  secondaryLabel: string | null;
  secondaryHref: string | null;
};

function enduranceLogPath(sport: string, workoutId: string, title?: string | null, intensity?: string | null): string | null {
  const q = new URLSearchParams({ workout: workoutId });
  if (title) q.set("title", title);
  if (intensity) q.set("intensity", intensity);
  if (sport === "running" || sport === "brick") return `/log/run?${q.toString()}`;
  if (sport === "cycling") return `/log/ride?${q.toString()}`;
  if (sport === "swimming") return `/log/swim?${q.toString()}`;
  if (sport === "mobility" || sport === "recovery") return `/recovery`;
  return null;
}

/**
 * Contextual actions for a scheduled workout card.
 * Preserves Race Day by callers skipping regular actions when intensity is race / event day.
 */
export function workoutActionLinks(input: {
  id: string;
  sport: string;
  title?: string | null;
  intensity?: string | null;
  status?: WorkoutActionStatus;
  hasLocalDraft?: boolean;
  returnTo?: string;
}): WorkoutActionLinks {
  const train = withReturnTo(`/train/${input.id}`, input.returnTo ?? "/home");
  const start = withReturnTo(`/train/${input.id}?mode=start`, input.returnTo ?? "/home");
  const logQuick = withReturnTo(`/train/${input.id}?mode=log`, input.returnTo ?? "/home");
  const enduranceLog = enduranceLogPath(input.sport, input.id, input.title, input.intensity);
  const strength = input.sport === "strength" || input.sport === "bodybuilding";
  const done = input.status === "completed";
  const skipped = input.status === "skipped" || input.status === "missed";
  const inProgress = input.status === "in_progress" || Boolean(input.hasLocalDraft);

  if (done) {
    return {
      startHref: null,
      logHref: null,
      resumeHref: null,
      viewHref: train,
      continueHref: null,
      primaryLabel: "View Results",
      primaryHref: train,
      secondaryLabel: "View Performance",
      secondaryHref: "/records",
    };
  }

  if (skipped) {
    return {
      startHref: start,
      logHref: strength ? logQuick : (enduranceLog ? withReturnTo(enduranceLog, input.returnTo ?? "/home") : logQuick),
      resumeHref: null,
      viewHref: train,
      continueHref: null,
      primaryLabel: "View",
      primaryHref: train,
      secondaryLabel: null,
      secondaryHref: null,
    };
  }

  if (inProgress) {
    return {
      startHref: start,
      logHref: null,
      resumeHref: train,
      viewHref: null,
      continueHref: train,
      primaryLabel: "Resume Workout",
      primaryHref: train,
      secondaryLabel: "Finish Session",
      secondaryHref: withReturnTo(`/train/${input.id}?mode=finish`, input.returnTo ?? "/home"),
    };
  }

  const logHref = strength
    ? logQuick
    : enduranceLog
      ? withReturnTo(enduranceLog, input.returnTo ?? "/home")
      : logQuick;

  return {
    startHref: start,
    logHref,
    resumeHref: null,
    viewHref: null,
    continueHref: null,
    primaryLabel: "Start Workout",
    primaryHref: start,
    secondaryLabel: "Log Workout",
    secondaryHref: logHref,
  };
}
