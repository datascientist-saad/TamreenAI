import assert from "node:assert/strict";
import test from "node:test";
import { classifyActivity, classifyExercise, muscleOverlap } from "./classification";

test("known exercises expose primary muscle groups", () => {
  const squat = classifyExercise("back_squat");
  assert.ok(squat.primaryMuscles.includes("quadriceps"));
  assert.ok(squat.confidence >= 0.8);
});

test("unknown exercises stay conservative with low confidence", () => {
  const unknown = classifyExercise("mystery_machine_curl");
  assert.equal(unknown.confidence < 0.5, true);
  assert.deepEqual(unknown.primaryMuscles, []);
});

test("strength and bodybuilding lower sessions overlap on shared muscles", () => {
  const strength = classifyActivity("strength", "Lower-body strength", "moderate");
  const hypertrophy = classifyActivity("bodybuilding", "Legs hypertrophy", "moderate");
  const overlap = muscleOverlap(strength, hypertrophy);
  assert.ok(overlap.primary.length >= 2);
  assert.ok(overlap.score >= 4);
});

test("easy recovery swimming is lower demand than threshold swim", () => {
  const easy = classifyActivity("swimming", "Endurance swim", "easy");
  const hard = classifyActivity("swimming", "Threshold swim", "threshold");
  assert.ok(hard.cardioDemand === "high" || hard.qualityBoost);
  assert.ok(easy.systemicFatigue !== "high" || easy.cardioDemand === "moderate");
});
