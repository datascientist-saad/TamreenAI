import assert from "node:assert/strict";
import test from "node:test";
import { estimateRecovery, normalizeSessionLoad, shouldAdaptAfterLoad } from "./recovery-model";

test("normalizeSessionLoad does not invent zeros for missing optional metrics", () => {
  const load = normalizeSessionLoad({
    sport: "running",
    title: "Easy run",
    intensity: "easy",
    durationMin: 40,
  });
  assert.ok(load.cardiovascular > 0);
  assert.ok(load.confidence < 1);
  assert.ok(load.notes.length >= 1);
});

test("strength volume contributes to muscular load without mixing km units", () => {
  const load = normalizeSessionLoad({
    sport: "strength",
    title: "Lower-body strength",
    intensity: "moderate",
    strengthVolumeKg: 8000,
    setsCompleted: 12,
    exerciseSlugs: ["back_squat", "romanian_deadlift"],
  });
  assert.ok((load.muscular.quadriceps ?? 0) > 0);
  assert.ok((load.muscular.hamstrings ?? 0) > 0);
});

test("insufficient history returns null recovery dimensions with low confidence", () => {
  const estimate = estimateRecovery({
    estimatedOn: "2026-12-04",
    recentLoads: [],
  });
  assert.equal(estimate.cardiovascular, null);
  assert.equal(estimate.systemic, null);
  assert.ok(estimate.confidence < 0.4);
  assert.match(estimate.disclaimer, /not a direct physiological measurement/i);
});

test("adaptation thresholds ignore minor load variance", () => {
  const minor = shouldAdaptAfterLoad({
    prescribedSystemic: 40,
    actualSystemic: 48,
  });
  assert.equal(minor.adapt, false);
});

test("pain reports force major adaptation", () => {
  const pain = shouldAdaptAfterLoad({
    prescribedSystemic: 40,
    actualSystemic: 40,
    painReported: true,
  });
  assert.equal(pain.adapt, true);
  assert.equal(pain.major, true);
});
