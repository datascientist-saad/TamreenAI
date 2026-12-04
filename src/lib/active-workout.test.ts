import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  clearActiveWorkout,
  getActiveWorkoutSnapshot,
  readActiveWorkout,
  resetActiveWorkoutCacheForTests,
  writeActiveWorkout,
  type ActiveWorkoutDraft,
} from "./active-workout";

const sample: ActiveWorkoutDraft = {
  workoutId: "11111111-1111-4111-8111-111111111111",
  title: "Bodybuilding push",
  activeIndex: 0,
  sets: [{
    exerciseName: "Bench press",
    exerciseId: "22222222-2222-4222-8222-222222222222",
    reps: 10,
    weightKg: 60,
    rpe: null,
    rir: null,
    restSeconds: null,
    tempo: null,
    warmup: false,
    notes: "",
  }],
  updatedAt: "2026-12-04T19:00:00.000Z",
};

const memory = new Map<string, string>();

afterEach(() => {
  memory.clear();
  resetActiveWorkoutCacheForTests();
});

describe("active workout snapshot stability", () => {
  it("returns the same object from getActiveWorkoutSnapshot until the draft changes", () => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        localStorage: {
          getItem: (key: string) => memory.get(key) ?? null,
          setItem: (key: string, value: string) => { memory.set(key, value); },
          removeItem: (key: string) => { memory.delete(key); },
        },
      },
    });

    writeActiveWorkout(sample);
    const first = getActiveWorkoutSnapshot();
    const second = getActiveWorkoutSnapshot();
    const third = readActiveWorkout();
    assert.ok(first);
    assert.equal(first, second);
    assert.equal(first, third);

    writeActiveWorkout({ ...sample, title: "Updated title", activeIndex: 1 });
    const afterWrite = getActiveWorkoutSnapshot();
    assert.ok(afterWrite);
    assert.notEqual(afterWrite, first);
    assert.equal(afterWrite.title, "Updated title");
    assert.equal(getActiveWorkoutSnapshot(), afterWrite);

    clearActiveWorkout(sample.workoutId);
    assert.equal(getActiveWorkoutSnapshot(), null);
    assert.equal(getActiveWorkoutSnapshot(), null);
  });
});
