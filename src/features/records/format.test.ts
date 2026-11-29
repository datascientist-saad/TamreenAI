import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeSport, relativeWidth, weekKey } from "./format";
import type { RecordMark } from "./types";

describe("records format helpers", () => {
  it("normalizes garmin and strava sport labels", () => {
    assert.equal(normalizeSport("trail_run"), "running");
    assert.equal(normalizeSport("VirtualRide"), "cycling");
    assert.equal(normalizeSport("open_water_swim"), "swimming");
    assert.equal(normalizeSport("weight_training"), "strength");
  });

  it("scales relative widths for higher-is-better units", () => {
    const items: RecordMark[] = [
      { key: "a", label: "A", value: "10", raw: 10, unit: "kg", kind: "pr", sport: "strength" },
      { key: "b", label: "B", value: "5", raw: 5, unit: "kg", kind: "pr", sport: "strength" },
    ];
    assert.equal(relativeWidth(items, items[0]), 100);
    assert.equal(relativeWidth(items, items[1]), 50);
  });

  it("builds ISO week keys from dates", () => {
    assert.equal(weekKey("2026-11-29"), "2026-11-23");
  });
});
