import assert from "node:assert/strict";
import test from "node:test";
import { adaptationCopy, evaluatePostWorkoutAdaptation } from "./adapt-after-log";

test("as-prescribed completion stays within stability rules", () => {
  const result = evaluatePostWorkoutAdaptation({
    sport: "strength",
    title: "Upper-body strength",
    intensity: "moderate",
    durationMin: 45,
    rpe: 7,
    strengthVolumeKg: 4000,
    setsCompleted: 9,
    setsPrescribed: 9,
    completedAsPlanned: true,
  });
  assert.equal(result.adapt, false);
});

test("pain triggers major adaptation proposal path", () => {
  const result = evaluatePostWorkoutAdaptation({
    sport: "running",
    title: "Easy run",
    intensity: "easy",
    durationMin: 40,
    rpe: 4,
    distanceM: 8000,
    completedAsPlanned: true,
    painReported: true,
  });
  assert.equal(result.adapt, true);
  assert.equal(result.major, true);
});

test("partial completion requests adaptation", () => {
  const result = evaluatePostWorkoutAdaptation({
    sport: "strength",
    title: "Lower-body strength",
    setsCompleted: 3,
    setsPrescribed: 12,
    completedAsPlanned: false,
    partial: true,
  });
  assert.equal(result.adapt, true);
});

test("adaptation copy explains schedule moves in plain language", () => {
  const text = adaptationCopy({
    completedTitle: "Lower-body strength",
    affectedTitle: "Tomorrow's leg hypertrophy",
    reason: "today produced a higher training load than planned.",
  });
  assert.match(text, /leg hypertrophy/i);
  assert.match(text, /Lower-body strength/);
});
