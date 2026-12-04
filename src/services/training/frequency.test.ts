import assert from "node:assert/strict";
import test from "node:test";
import {
  frequencyLabel,
  gymStimulusForSlot,
  parseFrequencyChoice,
  resolveSportQuotas,
  targetCountForSport,
  validateFrequencyPlan,
} from "./frequency";

test("parseFrequencyChoice treats ai and empty as adaptive null", () => {
  assert.equal(parseFrequencyChoice("ai"), null);
  assert.equal(parseFrequencyChoice(""), null);
  assert.equal(parseFrequencyChoice(3), 3);
  assert.equal(parseFrequencyChoice("7"), 7);
});

test("frequencyLabel describes every-day and AI choices", () => {
  assert.equal(frequencyLabel(null), "Let Tamreen AI decide");
  assert.equal(frequencyLabel(7), "Every day");
  assert.equal(frequencyLabel(2), "2 sessions per week");
});

test("shared gym attendance does not double-count strength and bodybuilding capacity", () => {
  const conflicts = validateFrequencyPlan({
    sports: ["strength", "bodybuilding", "running"],
    preferences: [
      { sport: "strength", sessionsPerWeek: 4, mode: "flexible" },
      { sport: "bodybuilding", sessionsPerWeek: 4, mode: "flexible" },
      { sport: "running", sessionsPerWeek: 3, mode: "flexible" },
    ],
    availableDays: [1, 2, 3, 4, 5],
    multipleSessionsPerDay: true,
    gymAttendancePerWeek: 5,
  });
  // 5 gym + 3 run = 8, capacity 10 → should not block solely due to double counting 4+4.
  assert.ok(!conflicts.some((row) => row.code === "frequency_exceeds_availability"));
});

test("blocking conflict when frequency exceeds available days without doubles", () => {
  const conflicts = validateFrequencyPlan({
    sports: ["running", "cycling", "swimming"],
    preferences: [
      { sport: "running", sessionsPerWeek: 4, mode: "fixed" },
      { sport: "cycling", sessionsPerWeek: 3, mode: "fixed" },
      { sport: "swimming", sessionsPerWeek: 3, mode: "fixed" },
    ],
    availableDays: [1, 2, 3, 4, 5],
    multipleSessionsPerDay: false,
  });
  assert.ok(conflicts.some((row) => row.severity === "blocking"));
  assert.ok(conflicts.some((row) => row.code === "needs_multiple_sessions" || row.code === "frequency_exceeds_availability"));
});

test("resolveSportQuotas expands triathlon into swim bike run", () => {
  const quotas = resolveSportQuotas({
    sports: ["triathlon"],
    preferences: [
      { sport: "running", sessionsPerWeek: 3, mode: "flexible" },
      { sport: "cycling", sessionsPerWeek: 2, mode: "flexible" },
      { sport: "swimming", sessionsPerWeek: 2, mode: "flexible" },
    ],
    availableDays: [1, 2, 3, 4, 5, 6],
    multipleSessionsPerDay: true,
  });
  assert.deepEqual(quotas.map((row) => row.sport).sort(), ["cycling", "running", "swimming"]);
});

test("daily gym attendance mixes stimuli instead of only heavy lifting", () => {
  const stimuli = Array.from({ length: 7 }, (_, index) => gymStimulusForSlot(index, 7));
  assert.ok(stimuli.includes("mobility") || stimuli.includes("recovery"));
  assert.ok(stimuli.includes("strength"));
  assert.ok(stimuli.includes("hypertrophy"));
});

test("strict preferred days block when frequency cannot fit", () => {
  const conflicts = validateFrequencyPlan({
    sports: ["running"],
    preferences: [{
      sport: "running",
      sessionsPerWeek: 4,
      mode: "fixed",
      preferredDays: [0, 2, 5],
      strictAvailability: true,
    }],
    availableDays: [0, 1, 2, 3, 4, 5],
    multipleSessionsPerDay: false,
  });
  assert.ok(conflicts.some((row) => row.code === "strict_days_running"));
});

test("targetCountForSport returns null for adaptive or missing prefs", () => {
  const quotas = resolveSportQuotas({
    sports: ["running"],
    preferences: [{ sport: "running", sessionsPerWeek: null, mode: "adaptive" }],
    availableDays: [1, 2, 3],
    multipleSessionsPerDay: false,
  });
  assert.equal(targetCountForSport(quotas, "running", 0), null);
});
