import { HomeDashboard } from "@/features/dashboard/home-dashboard";
import { loadHome } from "@/server/queries";
import { workoutHasLiveCamera } from "@/services/live/catalog";
import { recommendedWeeklyLoad } from "@/services/training/engine";

export default async function HomePage() {
  const data = await loadHome();
  const name = data.profile?.full_name || "athlete";
  const byDay = new Map<string, number>();
  for (const row of data.loads) {
    const day = String(row.started_at).slice(5, 10);
    byDay.set(day, (byDay.get(day) ?? 0) + Number(row.load ?? 0));
  }
  const points = [...byDay.entries()].map(([day, load]) => ({ day, load }));
  const target = recommendedWeeklyLoad({
    startDate: data.today,
    sports: [],
    primaryGoal: data.primaryGoal?.slug || "general_hybrid",
    goals: data.primaryGoal?.slug ? [data.primaryGoal.slug] : [],
    experience: data.experience,
    preferredDays: data.preferredDays,
    minutesPerDay: data.minutesPerDay,
    gymAccess: true,
    poolAccess: true,
    bikeAccess: true,
    eventDate: data.event?.starts_on ?? null,
    eventName: data.event?.name ?? null,
    avoidExercises: [],
    currentInjuryAreas: [],
    redFlag: false,
    weightKg: null,
    sex: null,
    reported: {},
  }) / 7;

  return (
    <HomeDashboard
      name={name}
      hour={data.hour}
      today={data.today}
      isDemo={Boolean(data.profile?.is_demo)}
      todayWorkouts={data.todayWorkouts.map((workout) => ({
        id: workout.id,
        sport: workout.sport,
        title: workout.title,
        duration_min: workout.duration_min,
        objective: workout.objective,
        why_text: workout.why_text,
        status: workout.status,
        intensity: workout.intensity,
        camera: workoutHasLiveCamera(workout.workout_exercises),
      }))}
      weekWorkouts={data.weekWorkouts}
      readiness={data.readiness}
      scores={data.scores}
      points={points}
      target={Math.round(target)}
      event={data.event}
      events={data.events}
      racePrepEvent={data.racePrepEvent}
      insight={data.insight}
      conflict={data.conflicts[0] ?? null}
      recovery={data.recovery}
      hasPlan={Boolean(data.plan)}
      whoop={
        data.whoop.connection.status === "connected"
        || data.whoop.connection.status === "error"
        || data.whoop.metrics.length > 0
          ? { status: data.whoop.connection.status, metrics: data.whoop.metrics }
          : null
      }
      garmin={data.garmin}
      strava={data.strava}
      primaryGoal={data.primaryGoal}
      todayExtras={data.todayExtras}
      todayWorkoutCalories={data.todayWorkoutCalories}
      todayActivityCount={data.todayActivityCount}
    />
  );
}
