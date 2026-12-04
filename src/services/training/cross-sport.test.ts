import assert from "node:assert/strict";
import test from "node:test";
import { findCrossSportConflicts } from "./cross-sport";
import type { PlannedSession } from "./engine";

function session(partial: Partial<PlannedSession> & Pick<PlannedSession, "date" | "title" | "sport">): PlannedSession {
  return {
    objective: "",
    durationMin: 50,
    intensity: "moderate",
    expectedLoad: 40,
    importance: "supporting",
    recoveryHours: 24,
    why: "",
    lowerBody: partial.sport === "running" || /lower|leg/i.test(partial.title),
    quality: false,
    phase: "build",
    structure: {},
    zones: {},
    exercises: [],
    ...partial,
  };
}

test("heavy lower strength then leg hypertrophy is flagged", () => {
  const findings = findCrossSportConflicts([
    session({ date: "2026-12-01", sport: "strength", title: "Lower-body strength", intensity: "moderate", lowerBody: true }),
    session({ date: "2026-12-02", sport: "bodybuilding", title: "Legs hypertrophy", intensity: "moderate", lowerBody: true }),
  ]);
  assert.ok(findings.some((row) => /muscular overlap|Secondary muscle/i.test(row.title)));
});

test("heavy lower then compatible upper body is not a primary clash", () => {
  const findings = findCrossSportConflicts([
    session({ date: "2026-12-01", sport: "strength", title: "Lower-body strength", intensity: "moderate", lowerBody: true }),
    session({ date: "2026-12-02", sport: "strength", title: "Upper-body strength", intensity: "moderate", lowerBody: false }),
  ]);
  assert.ok(!findings.some((row) => row.title === "Excessive muscular overlap"));
});

test("recovery after hard session is compatible", () => {
  const findings = findCrossSportConflicts([
    session({ date: "2026-12-01", sport: "running", title: "VO2 max intervals", intensity: "vo2", quality: true, lowerBody: true }),
    session({ date: "2026-12-02", sport: "mobility", title: "Mobility", intensity: "recovery" }),
  ]);
  assert.equal(findings.length, 0);
});

test("shoulder load before intense swim is flagged", () => {
  const findings = findCrossSportConflicts([
    session({ date: "2026-12-01", sport: "bodybuilding", title: "Push shoulders", intensity: "moderate" }),
    session({ date: "2026-12-02", sport: "swimming", title: "Threshold swim", intensity: "threshold", quality: true }),
  ]);
  assert.ok(findings.some((row) => /shoulder/i.test(row.title) || /overlap/i.test(row.title)));
});

test("cycling intervals then running intervals flagged", () => {
  const findings = findCrossSportConflicts([
    session({ date: "2026-12-01", sport: "cycling", title: "Sweet spot ride", intensity: "tempo", quality: true, lowerBody: true }),
    session({ date: "2026-12-02", sport: "running", title: "VO2 max intervals", intensity: "vo2", quality: true, lowerBody: true }),
  ]);
  assert.ok(findings.some((row) => /quality|overload|mechanical|muscular/i.test(row.title)));
});
