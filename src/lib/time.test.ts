import assert from "node:assert/strict";
import test from "node:test";
import { clockFromParts, clockParts, kgToDisplay, kgToInputValue, parsePaceList } from "./utils";

test("clockFromParts turns hours, minutes, and seconds into a total", () => {
  assert.deepEqual(clockFromParts("2", "15", "3"), { ok: true, seconds: 8103 });
  assert.deepEqual(clockFromParts("", "", ""), { ok: true, seconds: null });
  assert.deepEqual(clockFromParts("0", "0", "0"), { ok: true, seconds: null });
  assert.equal(clockFromParts("0", "70", "0").ok, false);
  assert.equal(clockFromParts("1", "2", "3.5").ok, false);
});

test("clockParts splits a saved result back into fields", () => {
  assert.deepEqual(clockParts(1500), { hours: "", minutes: "25", seconds: "0" });
  assert.deepEqual(clockParts(null), { hours: "", minutes: "", seconds: "" });
});

test("parsePaceList reads minute and second splits", () => {
  assert.deepEqual(parsePaceList("5:30, 5:28, 1:05:00"), { ok: true, seconds: [330, 328, 3900] });
  assert.equal(parsePaceList("330, 328").ok, false);
  assert.deepEqual(parsePaceList(""), { ok: true, seconds: [] });
});

test("kgToInputValue is numeric-only so weight fields stay editable", () => {
  assert.equal(kgToInputValue(60, "kg"), "60");
  assert.equal(kgToInputValue(82.5, "kg"), "82.5");
  assert.match(kgToDisplay(60, "kg"), /kg/);
  assert.doesNotMatch(kgToInputValue(60, "kg"), /[a-z]/i);
  assert.equal(Number(kgToInputValue(60, "lb")), 132.3);
});

test("court sports expose a train log path instead of an empty page", async () => {
  const { workoutActionLinks } = await import("./workout-actions");
  const actions = workoutActionLinks({
    id: "court-1",
    sport: "football",
    title: "Football practice",
    status: "planned",
  });
  assert.equal(actions.secondaryLabel, "Log Workout");
  assert.ok(actions.logHref?.includes("/train/court-1"));
  assert.ok(actions.logHref?.includes("mode=log"));
});
