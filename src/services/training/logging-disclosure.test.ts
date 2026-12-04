import assert from "node:assert/strict";
import test from "node:test";
import {
  derivedPaceSecPerKm,
  detailLevelFromExperience,
  isMetricVisible,
  metricsForSport,
} from "./logging-disclosure";

test("beginner strength sees essential metrics only by default", () => {
  const { level, visible } = metricsForSport("strength", "beginner");
  assert.equal(level, "essential");
  assert.ok(visible.includes("reps"));
  assert.ok(visible.includes("weight"));
  assert.equal(visible.includes("tempo"), false);
});

test("advanced runner can see splits and power metrics", () => {
  const { visible } = metricsForSport("running", "advanced");
  assert.ok(visible.includes("splits"));
  assert.ok(visible.includes("running_power"));
});

test("sport-specific experience is independent", () => {
  assert.equal(isMetricVisible("strength", "tempo", "advanced"), true);
  assert.equal(isMetricVisible("swimming", "swolf", "beginner"), false);
  assert.equal(isMetricVisible("swimming", "distance", "beginner"), true);
});

test("expanded mode reveals optional metrics", () => {
  assert.equal(isMetricVisible("running", "splits", "beginner", { expanded: true }), true);
});

test("detail override is remembered over experience", () => {
  assert.equal(detailLevelFromExperience("beginner", "advanced"), "advanced");
});

test("derived pace stays null when inputs are missing — never fabricated", () => {
  assert.equal(derivedPaceSecPerKm(null, 1800), null);
  assert.equal(derivedPaceSecPerKm(5000, null), null);
  assert.equal(derivedPaceSecPerKm(5000, 1500), 300);
});
