"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  Activity,
  Bell,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronRight,
  ClipboardCheck,
  Flag,
  Heart,
  Sparkles,
  Timer,
  Utensils,
} from "lucide-react";
import { DemoBanner, SafetyBanner } from "@/components/states";
import { ResumeWorkoutBanner } from "@/components/resume-workout";
import { EmptyState } from "@/components/ui/empty-state";
import { MetricCard } from "@/components/ui/metric-card";
import { ProgressIndicator } from "@/components/ui/progress-indicator";
import { WorkoutCard } from "@/components/ui/workout-card";
import { RacePrepCard } from "@/features/events/race-prep-card";
import { GarminWatchControls } from "@/features/garmin/watch-controls";
import { readProposedChange } from "@/features/plan/model";
import { ProposedChangesPanel } from "@/features/plan/proposed-changes";
import { AlsoPerformedList, WorkoutCaloriesBurned } from "@/features/wearables/also-performed";
import { readinessTone, recommendationLabel } from "@/lib/fitness";
import { withReturnTo } from "@/lib/navigation";
import { cn, formatDuration, greeting, shiftIsoDate, sportLabel } from "@/lib/utils";
import { classifyDate, type PolicyEvent } from "@/services/events/policy";
import type { RacePrepSnapshot } from "@/services/events/race-prep";
import type { DayExternalActivity } from "@/services/wearables/day-activities";
import type { GarminSnapshot } from "@/services/wearables/garmin-load";
import type { StravaConnectionView } from "@/services/wearables/strava-load";
import type { WhoopMetricView } from "@/services/wearables/whoop";

type TodayWorkout = {
  id: string;
  sport: string;
  title: string;
  duration_min: number | null;
  objective: string | null;
  why_text: string | null;
  status?: string | null;
  intensity?: string | null;
  camera?: boolean;
};

type WeekWorkout = {
  id: string;
  scheduled_date: string;
  sport: string;
  title: string;
  duration_min: number | null;
  status: string;
};

type Score = {
  dimension: string;
  score: number | null;
  explanation: string | null;
};

type Readiness = {
  blocked_for_safety?: boolean | null;
  overall?: number | null;
  explanation?: string | null;
  sleep?: number | null;
  recovery?: number | null;
  recent_load?: number | null;
  muscle_fatigue?: number | null;
  cardio_fatigue?: number | null;
  train_recommendation?: string | null;
  scored_on?: string | null;
};

export type HomeDashboardProps = {
  name: string;
  hour: number;
  today: string;
  isDemo: boolean;
  todayWorkouts: TodayWorkout[];
  weekWorkouts: WeekWorkout[];
  readiness: Readiness | null;
  scores: Score[];
  points: Array<{ day: string; load: number }>;
  target: number;
  event: {
    id: string;
    event_type: string;
    name: string;
    days: number;
    priority?: string | null;
    phase?: string | null;
    localStartsOn?: string;
    ends_on?: string | null;
  } | null;
  events?: Array<{
    id: string;
    event_type: string;
    name: string;
    days: number;
    priority?: string | null;
    phase?: string | null;
    racePrep?: RacePrepSnapshot | null;
    localStartsOn?: string;
    ends_on?: string | null;
  }>;
  racePrepEvent?: { id: string; racePrep: RacePrepSnapshot | null } | null;
  insight: { id: string; title: string; body: string; factors: unknown; proposed_changes?: unknown } | null;
  conflict: { title: string; explanation: string } | null;
  whoop: { status: string; metrics: WhoopMetricView[] } | null;
  garmin?: GarminSnapshot | null;
  strava?: { connection: StravaConnectionView } | null;
  primaryGoal?: { slug: string; name: string } | null;
  recovery?: {
    eventId: string;
    eventName: string;
    recoveryDays: number;
    endDate: string;
    medicalGuidance?: string;
    recommendations?: Array<{ title: string; detail: string }>;
  } | null;
  hasPlan?: boolean;
  todayExtras?: DayExternalActivity[];
  todayWorkoutCalories?: number;
  todayActivityCount?: number;
};

export function HomeDashboard({
  name,
  hour,
  today,
  isDemo,
  todayWorkouts,
  weekWorkouts,
  readiness,
  scores,
  points,
  target,
  insight,
  conflict,
  whoop,
  garmin = null,
  strava = null,
  primaryGoal = null,
  event,
  events = [],
  racePrepEvent = null,
  recovery = null,
  hasPlan = true,
  todayExtras = [],
  todayWorkoutCalories = 0,
  todayActivityCount = 0,
}: HomeDashboardProps) {
  const router = useRouter();
  const [pendingInsight, startInsight] = useTransition();
  const [insightDone, setInsightDone] = useState(false);
  const [showInsightDetail, setShowInsightDetail] = useState(false);
  const overall = scores.find((score) => score.dimension === "overall");
  const factors = Array.isArray(insight?.factors) ? insight.factors as Array<{ label: string; detail: string }> : [];
  const activeEvents = events.length ? events : event ? [event] : [];
  const completedWeek = weekWorkouts.filter((w) => w.status === "completed").length;
  const plannedWeek = weekWorkouts.length;
  const weekMinutes = weekWorkouts.reduce((sum, w) => sum + (w.duration_min ?? 0), 0);
  const weekLoad = points.reduce((sum, point) => sum + point.load, 0);
  const scheduleEvents: PolicyEvent[] = activeEvents.flatMap((item) => {
    const startsOn = item.localStartsOn || shiftIsoDate(today, item.days);
    if (!startsOn) return [];
    return [{
      id: item.id,
      name: item.name,
      startsOn,
      endsOn: item.ends_on,
      priority: item.priority === "secondary" || item.priority === "practice" ? item.priority : "primary",
      discipline: item.event_type || "other",
    }];
  });
  const todayProtection = classifyDate(today, scheduleEvents);
  const todayEvent = todayProtection.role === "event"
    ? activeEvents.find((item) => item.id === todayProtection.event?.id) ?? null
    : null;
  const recoveryName = todayProtection.role === "recovery_only" ? todayProtection.event?.name ?? null : null;
  const upcomingEvent = activeEvents.find((item) => (item.priority === "primary") || item.days > 0) ?? activeEvents[0] ?? null;
  const eventSessions = todayWorkouts.filter((w) => w.intensity === "race" || /event|race|marathon|triathlon|ironman/i.test(w.title));
  const openEventSession = eventSessions.find((w) => w.status !== "completed") ?? null;
  const orderedToday = [...todayWorkouts].sort((a, b) => {
    const aDone = a.status === "completed" ? 1 : 0;
    const bDone = b.status === "completed" ? 1 : 0;
    return aDone - bDone;
  });
  // Completed race days stay Done — do not keep promoting them as the Start CTA.
  const primaryToday = todayEvent || openEventSession
    ? openEventSession
    : (orderedToday.find((w) => w.status !== "completed") ?? orderedToday[0] ?? null);
  const nextWorkout = primaryToday;
  const nextPlanned = weekWorkouts.find((w) => w.scheduled_date > today && w.status !== "completed") ?? null;
  const dateLabel = new Date(`${today}T12:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const todayReturn = "/home";
  const eventHref = (id: string) => withReturnTo(`/events/${id}`, todayReturn);

  const fromList = activeEvents.find((item): item is typeof item & { racePrep: RacePrepSnapshot } =>
    "racePrep" in item && Boolean(item.racePrep),
  );
  const prep: RacePrepSnapshot | null = racePrepEvent?.racePrep ?? fromList?.racePrep ?? null;
  const prepEventId = racePrepEvent?.id ?? fromList?.id ?? null;
  const isRaceDay = Boolean(todayEvent) || prep?.phase === "race_day";
  const showUpcomingRaceRow = Boolean(prep && prepEventId && !isRaceDay && prep.phase !== "recover" && prep.phase !== "result");
  const isRecoveryDay = Boolean(recoveryName) && !todayEvent;

  const readinessScore = readiness?.overall == null ? null : Number(readiness.overall);
  const readinessHint = recommendationLabel(
    readiness?.train_recommendation ?? (readinessScore == null ? null : "train_as_planned"),
  );
  const readinessToneValue = readinessTone(readinessScore);

  const proposed = Array.isArray(insight?.proposed_changes)
    ? (insight.proposed_changes as Array<Record<string, unknown>>).map((row, index) => {
      const change = readProposedChange(row, index, insight?.body ?? "Adaptive schedule change");
      return {
        ...change,
        impact: change.impact ?? "Updates upcoming sessions only. Completed workouts stay unchanged.",
        eventGoals: Array.isArray(row.eventGoals) ? row.eventGoals.map(String) : activeEvents.slice(0, 2).map((item) => item.name),
        detail: change.detail ?? insight?.body ?? null,
      };
    })
    : insight
      ? [{
        id: insight.id,
        title: insight.title,
        fromDate: "Current plan",
        toDate: "Adjusted plan",
        reason: insight.body,
        impact: "Applies only after you accept. Completed history is preserved.",
        eventGoals: activeEvents.slice(0, 2).map((item) => item.name),
        detail: factors.map((factor) => `${factor.label}: ${factor.detail}`).join(" "),
      }]
      : [];

  const coachHref = insight
    ? `/ai?kind=change&id=${encodeURIComponent(insight.id)}&context=${encodeURIComponent(insight.title)}&body=${encodeURIComponent(insight.body.slice(0, 280))}&from=${encodeURIComponent("/home")}`
    : "/ai";

  const prepHref = prepEventId
    ? `/events/${prepEventId}/prep?from=${encodeURIComponent("/home")}`
    : null;

  const performanceHref = overall?.score != null
    ? withReturnTo("/progress/overall", todayReturn)
    : "/progress";

  const focusLine = nextWorkout && nextWorkout.status !== "completed"
    ? `Focus: ${nextWorkout.title}`
    : upcomingEvent
      ? upcomingEvent.days < 0
        ? `${upcomingEvent.name} is in progress`
        : upcomingEvent.days === 0
          ? `Event day · ${upcomingEvent.name}`
          : `${upcomingEvent.name} in ${upcomingEvent.days} day${upcomingEvent.days === 1 ? "" : "s"}`
      : primaryGoal
        ? `Goal: ${primaryGoal.name}`
        : readinessHint;

  const bodySignals = buildBodySignals(garmin, whoop);
  const recentActivities = (garmin?.recentActivities ?? []).slice(0, 3);
  const stravaConnected = strava?.connection.status === "connected" || strava?.connection.status === "error";
  const garminLinked = Boolean(
    garmin?.connection
    && (garmin.connection.status === "connected"
      || garmin.connection.status === "error"
      || garmin.connection.status === "pending"),
  );

  return (
    <main className="home-shell mx-auto grid w-full min-w-0 max-w-5xl gap-3 px-3 py-3 *:min-w-0 sm:gap-4 sm:px-4 sm:py-5 md:max-w-6xl md:px-6 lg:px-8">
      <section className="home-hero relative overflow-visible rounded-[var(--radius-lg)] border border-line p-3.5 sm:p-5">
        <div className="home-hero-glow pointer-events-none overflow-hidden rounded-[var(--radius-lg)]" aria-hidden />
        <header className="relative z-20 flex items-start justify-between gap-2 sm:gap-3">
          <div className="min-w-0 flex-1">
            <p className="caption">{dateLabel}</p>
            <h1 className="page-title mt-0.5 truncate">{greeting(name, hour)}</h1>
            <p className="mt-1.5 line-clamp-2 max-w-xl text-sm text-muted">{focusLine}</p>
            {isDemo ? <div className="mt-2"><DemoBanner /></div> : null}
          </div>
          <div className="relative z-30 flex shrink-0 items-center gap-0.5 sm:gap-1">
            <GarminWatchControls snapshot={garmin} returnTo="/home" />
            <Link href="/notifications" className="btn btn-ghost btn-sm min-h-11 min-w-11" aria-label="Notifications">
              <Bell size={16} strokeWidth={1.75} aria-hidden />
            </Link>
            <span className="hidden md:contents">
              <Link href="/profile" className="btn btn-ghost btn-sm min-h-11">Profile</Link>
            </span>
          </div>
        </header>

        <div className="relative z-[1] mt-3.5 grid grid-cols-2 gap-2 sm:mt-4 sm:grid-cols-4">
          <MetricCard
            label="Readiness"
            value={readinessScore == null ? "—" : Math.round(readinessScore)}
            hint={readinessHint}
            icon={Activity}
            href={readinessScore == null ? "/recovery?tab=checkin" : "/recovery"}
            tone={readinessToneValue === "none" ? "brand" : readinessToneValue}
          />
          <MetricCard
            label="Performance"
            value={overall?.score == null ? "—" : Math.round(Number(overall.score))}
            hint={overall?.explanation ?? "Open score breakdown"}
            icon={ChartNoAxesCombined}
            href={performanceHref}
            tone="brand"
          />
          <MetricCard
            label="This week"
            value={`${completedWeek}/${Math.max(plannedWeek, 0)}`}
            hint={plannedWeek ? `${weekMinutes} min planned` : "No sessions yet"}
            icon={CalendarDays}
            href="/plan"
          />
          <MetricCard
            label="Load"
            value={Math.round(weekLoad)}
            hint={target ? `Daily target ~${target}` : "Training load"}
            icon={Timer}
            href="/analytics?metric=load&range=7d"
          />
        </div>

        {bodySignals.length ? (
          <div className="relative z-[1] mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {bodySignals.map((signal) => (
              <Link
                key={signal.label}
                href={signal.href}
                className="min-h-9 min-w-0 rounded-[var(--radius-sm)] bg-elevated/80 px-2 py-1.5 text-xs transition-colors hover:bg-elevated"
              >
                <span className="block truncate text-[10px] font-semibold uppercase tracking-wide text-muted">{signal.label}</span>
                <span className="metric mt-0.5 block font-bold leading-tight text-ink">
                  {signal.value}
                  {signal.unit ? <span className="ml-0.5 text-[10px] font-medium text-muted">{signal.unit}</span> : null}
                </span>
              </Link>
            ))}
          </div>
        ) : null}
      </section>

      {readiness?.blocked_for_safety ? <SafetyBanner /> : null}
      <ResumeWorkoutBanner />

      {recovery ? (
        <Link
          href="/recovery?tab=checkin"
          className="app-card flex items-center gap-3 border-l-2 border-l-maroon px-3 py-3 transition-colors hover:bg-elevated"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Recovery · {recovery.eventName}</span>
            <span className="caption">~{recovery.recoveryDays} easy days · through {recovery.endDate}</span>
          </span>
          <ChevronRight size={16} className="shrink-0 text-muted" aria-hidden />
        </Link>
      ) : null}

      <section className="grid gap-2">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h2 className="section-title">
            {todayEvent ? "Today's event" : isRecoveryDay ? "Today's recovery" : "Today"}
          </h2>
          <Link className="text-sm font-semibold text-maroon" href="/plan">Plan</Link>
        </div>

        {todayEvent && prep ? (
          <Link href={prepHref ?? eventHref(todayEvent.id)} className="app-card flex items-center gap-3 p-3 transition-colors hover:bg-elevated">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-maroon-soft text-maroon">
              <Flag size={16} strokeWidth={1.75} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold">{todayEvent.name}</span>
              <span className="caption">{prep.countdownLabel} · {prep.kitProgress.label}</span>
            </span>
            <ChevronRight size={16} className="shrink-0 text-muted" aria-hidden />
          </Link>
        ) : todayEvent ? (
          <Link href={`/events/${todayEvent.id}/prep?from=${encodeURIComponent("/home")}`} className="app-card flex items-center gap-3 p-3 transition-colors hover:bg-elevated">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-maroon-soft text-maroon">
              <Flag size={16} strokeWidth={1.75} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold">{todayEvent.name}</span>
              <span className="caption">Event day · open prep</span>
            </span>
            <ChevronRight size={16} className="shrink-0 text-muted" aria-hidden />
          </Link>
        ) : isRecoveryDay ? (
          <article className="app-card flex items-center gap-3 p-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-maroon-soft text-maroon">
              <Heart size={16} strokeWidth={1.75} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold">Recovery, mobility, and rest</span>
              <span className="caption">No workout · day before {recoveryName}</span>
            </span>
            {prepHref ? <Link className="btn btn-ghost btn-sm" href={prepHref}>Prep</Link> : null}
          </article>
        ) : !hasPlan ? (
          <EmptyState
            title="Create your first plan"
            body="Tamreen builds a hybrid week from your sports, days, and goal event."
            href="/onboarding"
            action="Create your first plan"
            icon={CalendarDays}
          />
        ) : todayWorkouts.length === 0 ? (
          <EmptyState
            title="Rest day"
            body={nextPlanned
              ? `Next: ${nextPlanned.title} on ${nextPlanned.scheduled_date}.`
              : "Nothing scheduled. Open the plan or log a free session."}
            href={nextPlanned ? withReturnTo(`/train/${nextPlanned.id}`, todayReturn) : "/train"}
            action={nextPlanned ? "Open next session" : "Log an activity"}
            icon={CalendarDays}
          />
        ) : (
          <div className="grid gap-2">
            {nextWorkout ? (
              <WorkoutCard
                id={nextWorkout.id}
                sport={nextWorkout.sport}
                title={nextWorkout.title}
                durationMin={nextWorkout.duration_min}
                intensity={nextWorkout.intensity}
                status={nextWorkout.status}
                objective={nextWorkout.objective}
                returnTo={todayReturn}
                showLogActions={!(todayEvent || nextWorkout.intensity === "race")}
                actionLabel={
                  nextWorkout.status === "completed"
                    ? "View Results"
                    : nextWorkout.camera
                      ? "Start · camera"
                      : undefined
                }
              />
            ) : null}
            {orderedToday.length > 1 ? (
              <ul className="app-card divide-y divide-line px-1">
                {orderedToday.filter((w) => w.id !== nextWorkout?.id).map((workout) => (
                  <li key={workout.id}>
                    <WorkoutCard
                      id={workout.id}
                      sport={workout.sport}
                      title={workout.title}
                      durationMin={workout.duration_min}
                      intensity={workout.intensity}
                      status={workout.status}
                      returnTo={todayReturn}
                      compact
                      showLogActions={!(todayEvent || workout.intensity === "race")}
                    />
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
        <AlsoPerformedList
          activities={todayExtras}
          returnTo={todayReturn}
          showWhenEmpty={garminLinked}
          syncReturnTo={todayReturn}
        />
        <WorkoutCaloriesBurned
          kcal={todayWorkoutCalories}
          activityCount={todayActivityCount}
          showWhenEmpty={garminLinked}
        />
      </section>

      {showUpcomingRaceRow && prep && prepEventId ? (
        <RacePrepCard
          model={{
            eventId: prepEventId,
            eventName: prep.eventName,
            countdownLabel: prep.countdownLabel,
            countdownAnnounce: prep.countdownAnnounce,
            startLabel: prep.startLabel,
            startTimeLabel: prep.startTimeLabel,
            timeZoneDisplay: prep.timeZoneDisplay,
            eventDateLabel: prep.eventDateLabel,
            needsStartTime: prep.needsStartTime,
            kitProgress: prep.kitProgress,
            phase: prep.phase,
            imageUrl: prep.imageUrl,
            from: "/home",
          }}
        />
      ) : null}

      {insight && !insightDone ? (
        <section className="app-card grid gap-2 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-semibold">{insight.title}</p>
              <p className="mt-0.5 line-clamp-2 text-sm text-muted">{insight.body}</p>
            </div>
            <Link className="btn btn-ghost btn-sm shrink-0" href={coachHref}>Ask</Link>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm w-full sm:w-auto"
            onClick={() => setShowInsightDetail((open) => !open)}
          >
            {showInsightDetail ? "Hide changes" : "Review changes"}
          </button>
          {showInsightDetail ? (
            <ProposedChangesPanel
              proposalId={insight.id}
              explanation={insight.body}
              changes={proposed}
              onAcceptAll={async (id) => {
                startInsight(async () => {
                  const { respondToRecommendation } = await import("@/server/actions");
                  await respondToRecommendation(id, true);
                  setInsightDone(true);
                  router.refresh();
                });
              }}
              onRejectAll={async (id) => {
                startInsight(async () => {
                  const { respondToRecommendation } = await import("@/server/actions");
                  await respondToRecommendation(id, false);
                  setInsightDone(true);
                  router.refresh();
                });
              }}
            />
          ) : null}
          {pendingInsight ? <p className="sr-only" role="status">Saving recommendation response</p> : null}
        </section>
      ) : null}

      {conflict ? (
        <Link
          href="/conflicts"
          className="app-card flex items-center gap-3 border-l-2 border-l-danger px-3 py-3 transition-colors hover:bg-elevated"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-danger">{conflict.title}</span>
            <span className="caption line-clamp-1">{conflict.explanation}</span>
          </span>
          <ChevronRight size={16} className="shrink-0 text-muted" aria-hidden />
        </Link>
      ) : null}

      <section className="app-card grid gap-3 p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="section-title">Week</h2>
          <Link className="text-sm font-semibold text-maroon" href="/progress">Progress</Link>
        </div>
        <Link href="/plan" className="grid gap-2 rounded-[var(--radius-sm)] transition-colors hover:bg-elevated">
          <ProgressIndicator
            value={completedWeek}
            max={Math.max(plannedWeek, 1)}
            label={`${completedWeek}/${plannedWeek} · ${weekMinutes} min`}
          />
        </Link>
        <WeekDots today={today} workouts={weekWorkouts} />
      </section>

      <section className="grid gap-2">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h2 className="section-title">Connected</h2>
          <Link className="text-sm font-semibold text-maroon" href="/devices">Manage</Link>
        </div>
        <div className="flex flex-wrap gap-2">
          <ConnectionChip
            label="Garmin"
            href="/devices"
            status={garmin?.connection.status ?? "disconnected"}
            detail={garmin?.deviceName ?? (garmin?.connection.lastSyncAt ? "Synced" : null)}
          />
          <ConnectionChip
            label="Strava"
            href="/devices"
            status={strava?.connection.status ?? "disconnected"}
            detail={strava?.connection.athleteName ?? null}
          />
          <ConnectionChip
            label="WHOOP"
            href="/recovery"
            status={whoop?.status ?? "disconnected"}
            detail={whoop?.metrics[0]?.recoveryScore != null ? `Recovery ${Math.round(Number(whoop.metrics[0].recoveryScore))}` : null}
          />
        </div>
        {recentActivities.length || stravaConnected ? (
          <ul className="app-card divide-y divide-line">
            {recentActivities.map((activity) => {
              const id = String(activity.id);
              const title = String(activity.title ?? activity.sport ?? "Activity");
              const started = String(activity.started_at ?? "").slice(0, 10);
              const duration = activity.duration_seconds != null
                ? formatDuration(Math.round(Number(activity.duration_seconds) / 60))
                : null;
              return (
                <li key={id}>
                  <Link href={`/activities/${id}`} className="flex min-h-11 items-center gap-3 px-3 py-2 transition-colors hover:bg-elevated">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{title}</span>
                      <span className="caption">Garmin{started ? ` · ${started}` : ""}{duration ? ` · ${duration}` : ""}</span>
                    </span>
                    <ChevronRight size={14} className="shrink-0 text-muted" aria-hidden />
                  </Link>
                </li>
              );
            })}
            {stravaConnected && !recentActivities.length ? (
              <li>
                <Link href="/records?view=sports" className="flex min-h-11 items-center gap-3 px-3 py-2 transition-colors hover:bg-elevated">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">Strava feed</span>
                    <span className="caption">Open records for recent activities</span>
                  </span>
                  <ChevronRight size={14} className="shrink-0 text-muted" aria-hidden />
                </Link>
              </li>
            ) : null}
          </ul>
        ) : null}
      </section>

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {nextWorkout && !todayEvent ? (
          <QuickAction href={withReturnTo(`/train/${nextWorkout.id}`, todayReturn)} icon={Sparkles} label="Start" />
        ) : (
          <QuickAction href="/train" icon={Sparkles} label="Train" />
        )}
        <QuickAction href="/recovery?tab=checkin" icon={ClipboardCheck} label="Check-in" />
        <QuickAction href="/health" icon={Heart} label="Health" />
        {todayEvent || nextWorkout ? (
          <QuickAction href="/nutrition" icon={Utensils} label="Fueling" />
        ) : (
          <QuickAction href="/plan?tab=events" icon={Flag} label="Events" />
        )}
      </section>
    </main>
  );
}

function formatSignalNumber(value: number, compact = false) {
  if (compact && Math.abs(value) >= 10_000) {
    return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);
  }
  return Math.round(value).toLocaleString("en");
}

function buildBodySignals(
  garmin: GarminSnapshot | null,
  whoop: { metrics: WhoopMetricView[] } | null,
) {
  const signals: Array<{ label: string; value: string; unit?: string; href: string }> = [];
  const daily = garmin?.daily;
  const sleep = garmin?.sleep;
  const whoopMetric = whoop?.metrics[0];

  if (daily?.resting_heart_rate != null) {
    signals.push({ label: "RHR", value: String(Math.round(Number(daily.resting_heart_rate))), unit: "bpm", href: "/health/metrics/resting_hr" });
  } else if (whoopMetric?.restingHeartRate != null) {
    signals.push({ label: "RHR", value: String(Math.round(Number(whoopMetric.restingHeartRate))), unit: "bpm", href: "/recovery" });
  }

  if (sleep?.overnight_hrv_ms != null) {
    signals.push({ label: "HRV", value: String(Math.round(Number(sleep.overnight_hrv_ms))), unit: "ms", href: "/health/metrics/overnight_hrv" });
  } else if (whoopMetric?.hrvRmssdMilli != null) {
    signals.push({ label: "HRV", value: String(Math.round(Number(whoopMetric.hrvRmssdMilli))), unit: "ms", href: "/recovery" });
  }

  if (sleep?.sleep_score != null) {
    signals.push({ label: "Sleep", value: String(Math.round(Number(sleep.sleep_score))), href: "/health/metrics/sleep_score" });
  } else if (whoopMetric?.sleepPerformancePercentage != null) {
    signals.push({ label: "Sleep", value: String(Math.round(Number(whoopMetric.sleepPerformancePercentage))), href: "/recovery" });
  } else if (sleep?.duration_seconds != null) {
    signals.push({
      label: "Sleep",
      value: String(Math.round((Number(sleep.duration_seconds) / 3600) * 10) / 10),
      unit: "h",
      href: "/health/metrics/sleep_duration",
    });
  }

  const bodyBattery = daily?.body_battery_current ?? daily?.body_battery_highest;
  if (bodyBattery != null) {
    signals.push({ label: "Battery", value: String(Math.round(Number(bodyBattery))), href: "/health/metrics/body_battery" });
  }

  if (daily?.stress_avg != null) {
    signals.push({ label: "Stress", value: String(Math.round(Number(daily.stress_avg))), href: "/health/metrics/stress_avg" });
  }

  if (daily?.steps != null) {
    signals.push({ label: "Steps", value: formatSignalNumber(Number(daily.steps), true), href: "/health/metrics/daily_steps" });
  }

  if (daily?.active_calories != null) {
    signals.push({
      label: "Cal",
      value: formatSignalNumber(Number(daily.active_calories), true),
      unit: "kcal",
      href: "/health/metrics/active_calories",
    });
  } else if (whoopMetric?.kilojoule != null) {
    signals.push({
      label: "Cal",
      value: formatSignalNumber(Number(whoopMetric.kilojoule) / 4.184, true),
      unit: "kcal",
      href: "/recovery",
    });
  }

  if (whoopMetric?.strain != null) {
    signals.push({ label: "Strain", value: String(Math.round(Number(whoopMetric.strain) * 10) / 10), href: "/recovery" });
  }

  // Keep the strip glanceable: two rows of three on mobile, one row on wider screens.
  return signals.slice(0, 6);
}

function ConnectionChip({
  label,
  href,
  status,
  detail,
}: {
  label: string;
  href: string;
  status: string;
  detail?: string | null;
}) {
  const connected = status === "connected";
  const error = status === "error";
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex max-w-full items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ring-1 transition-colors",
        connected ? "bg-success-soft text-success ring-success/20"
          : error ? "bg-danger/10 text-danger ring-danger/20"
            : "bg-elevated text-muted ring-line",
      )}
    >
      <span>{label}</span>
      <span className="truncate opacity-80">
        {connected ? (detail || "On") : error ? "Reconnect" : "Off"}
      </span>
    </Link>
  );
}

function QuickAction({
  href,
  icon: Icon,
  label,
}: {
  href: string;
  icon: typeof Sparkles;
  label: string;
}) {
  return (
    <Link
      href={href}
      className="app-card home-metric-tile flex min-h-12 items-center gap-2 px-3 py-2 text-sm font-semibold transition-[transform,background-color,border-color] duration-150 hover:border-maroon/30 hover:bg-elevated"
    >
      <Icon size={15} strokeWidth={1.75} className="shrink-0 text-maroon" aria-hidden />
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </Link>
  );
}

function WeekDots({
  today,
  workouts,
}: {
  today: string;
  workouts: WeekWorkout[];
}) {
  const days = Array.from({ length: 7 }, (_, index) => shiftIsoDate(today, index));
  return (
    <div className="grid grid-cols-7 gap-1.5">
      {days.map((date) => {
        const rows = workouts.filter((workout) => workout.scheduled_date === date);
        const done = rows.some((row) => row.status === "completed");
        const planned = rows.length > 0;
        const label = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "narrow", timeZone: "UTC" });
        return (
          <Link
            key={date}
            href={rows[0] ? withReturnTo(`/train/${rows[0].id}`, "/home") : `/plan?day=${date}`}
            className={cn(
              "grid min-h-10 place-items-center gap-1 rounded-[var(--radius-sm)] py-1 text-center transition-colors hover:bg-elevated",
              date === today && "bg-maroon-soft/50",
            )}
            title={rows.length ? rows.map((r) => r.title).join(", ") : "Rest"}
          >
            <span className="text-[10px] font-bold uppercase text-muted">{label}</span>
            <span
              className={
                date === today
                  ? "h-2 w-2 rounded-full bg-maroon"
                  : done
                    ? "h-2 w-2 rounded-full bg-success"
                    : planned
                      ? "h-2 w-2 rounded-full bg-line ring-1 ring-muted/40"
                      : "h-2 w-2 rounded-full bg-transparent ring-1 ring-line"
              }
              aria-hidden
            />
            <span className="sr-only">
              {date === today ? "Today" : label}: {rows.length ? rows.map((r) => `${sportLabel(r.sport)} ${r.title}`).join(", ") : "Rest"}
            </span>
          </Link>
        );
      })}
    </div>
  );
}
