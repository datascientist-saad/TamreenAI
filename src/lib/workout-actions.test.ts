import assert from "node:assert/strict";
import test from "node:test";
import { workoutActionLinks } from "./workout-actions";

test("planned strength workout exposes Start and Log", () => {
  const actions = workoutActionLinks({
    id: "w1",
    sport: "strength",
    title: "Lower-body strength",
    status: "planned",
  });
  assert.equal(actions.primaryLabel, "Start Workout");
  assert.equal(actions.secondaryLabel, "Log Workout");
  assert.ok(actions.logHref?.includes("mode=log"));
});

test("in-progress draft exposes Resume", () => {
  const actions = workoutActionLinks({
    id: "w1",
    sport: "strength",
    status: "planned",
    hasLocalDraft: true,
  });
  assert.equal(actions.primaryLabel, "Resume Workout");
  assert.equal(actions.secondaryLabel, "Finish Session");
});

test("completed workout exposes results actions", () => {
  const actions = workoutActionLinks({
    id: "w1",
    sport: "running",
    status: "completed",
  });
  assert.equal(actions.primaryLabel, "View Results");
  assert.equal(actions.secondaryLabel, "View Performance");
});

test("each sport gets its own log path for endurance", () => {
  const run = workoutActionLinks({ id: "a", sport: "running", status: "planned" });
  const ride = workoutActionLinks({ id: "b", sport: "cycling", status: "planned" });
  const swim = workoutActionLinks({ id: "c", sport: "swimming", status: "planned" });
  assert.ok(run.logHref?.includes("/log/run"));
  assert.ok(ride.logHref?.includes("/log/ride"));
  assert.ok(swim.logHref?.includes("/log/swim"));
});
