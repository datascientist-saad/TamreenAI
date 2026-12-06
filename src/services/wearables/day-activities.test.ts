import assert from "node:assert/strict";
import test from "node:test";
import {
  localDateOfInstant,
  partitionDayActivities,
  rollupActivitiesByDay,
  sumActivityCalories,
  type DayExternalActivity,
} from "./day-activities";

function activity(partial: Partial<DayExternalActivity> & Pick<DayExternalActivity, "id" | "started_at">): DayExternalActivity {
  return {
    provider: "garmin",
    sport: "running",
    title: "Easy run",
    duration_seconds: 2400,
    distance_m: 5000,
    calories: 320,
    match_status: "unmatched",
    matched_workout_id: null,
    local_day: partial.started_at.slice(0, 10),
    ...partial,
  };
}

test("localDateOfInstant uses athlete timezone, not UTC date alone", () => {
  // 2026-12-05 22:30 UTC is already Dec 6 in Asia/Qatar (UTC+3).
  assert.equal(localDateOfInstant("2026-12-05T22:30:00.000Z", "Asia/Qatar"), "2026-12-06");
  assert.equal(localDateOfInstant("2026-12-05T22:30:00.000Z", "UTC"), "2026-12-05");
});

test("sumActivityCalories ignores nulls and negatives", () => {
  assert.equal(sumActivityCalories([{ calories: 100 }, { calories: null }, { calories: -5 }, { calories: 50.6 }]), 150.6);
});

test("partitionDayActivities keeps matched plan evidence out of extras", () => {
  const planned = [{
    id: "w1",
    sport: "running",
    scheduledDate: "2026-12-06",
    title: "Easy run",
    durationMin: 40,
    distanceM: 5000,
    status: "planned",
  }];
  const matchedUpload = activity({
    id: "a1",
    started_at: "2026-12-06T05:00:00.000Z",
    local_day: "2026-12-06",
    match_status: "auto",
    matched_workout_id: "w1",
    calories: 300,
  });
  const extraUpload = activity({
    id: "a2",
    sport: "cycling",
    title: "Commute",
    started_at: "2026-12-06T14:00:00.000Z",
    local_day: "2026-12-06",
    duration_seconds: 1200,
    distance_m: 8000,
    calories: 180,
  });

  const rollup = partitionDayActivities([matchedUpload, extraUpload], planned);
  assert.equal(rollup.matched.length, 1);
  assert.equal(rollup.matched[0]?.id, "a1");
  assert.equal(rollup.extras.length, 1);
  assert.equal(rollup.extras[0]?.id, "a2");
  assert.equal(rollup.workoutCaloriesBurned, 480);
});

test("partition soft-matches unmatched same-day uploads so extras stay truly extra", () => {
  const planned = [{
    id: "w1",
    sport: "running",
    scheduledDate: "2026-12-06",
    title: "Tempo",
    durationMin: 40,
    status: "planned",
  }];
  const rollup = partitionDayActivities([
    activity({
      id: "a1",
      started_at: "2026-12-06T06:00:00.000Z",
      local_day: "2026-12-06",
      duration_seconds: 2400,
    }),
    activity({
      id: "a2",
      sport: "strength",
      title: "Hotel gym",
      started_at: "2026-12-06T18:00:00.000Z",
      local_day: "2026-12-06",
      duration_seconds: 2700,
      calories: 220,
    }),
  ], planned);

  assert.equal(rollup.matched.map((row) => row.id).join(","), "a1");
  assert.equal(rollup.extras.map((row) => row.id).join(","), "a2");
});

test("rollupActivitiesByDay groups independently per local day", () => {
  const byDay = rollupActivitiesByDay([
    activity({ id: "a1", started_at: "2026-12-05T08:00:00.000Z", local_day: "2026-12-05", calories: 100 }),
    activity({ id: "a2", started_at: "2026-12-06T08:00:00.000Z", local_day: "2026-12-06", calories: 200 }),
  ]);
  assert.equal(byDay["2026-12-05"]?.workoutCaloriesBurned, 100);
  assert.equal(byDay["2026-12-06"]?.workoutCaloriesBurned, 200);
});
