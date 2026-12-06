import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPlanHref,
  resolveBackHref,
  sanitizeReturnTo,
  weekPosition,
  weekStartMonday,
  withReturnTo,
} from "./navigation";

describe("navigation helpers", () => {
  it("sanitizes in-app return paths and rejects external urls", () => {
    assert.equal(sanitizeReturnTo("/plan?week=2026-03-16&day=2026-03-18"), "/plan?week=2026-03-16&day=2026-03-18");
    assert.equal(sanitizeReturnTo("/home"), "/home");
    assert.equal(sanitizeReturnTo("https://evil.example/home"), null);
    assert.equal(sanitizeReturnTo("//evil.example"), null);
    assert.equal(sanitizeReturnTo("/admin"), null);
  });

  it("falls back to safe parents", () => {
    assert.equal(resolveBackHref(null, "event"), "/events");
    assert.equal(resolveBackHref("/home", "event"), "/home");
    assert.equal(resolveBackHref("/plan?week=2026-03-16", "event"), "/plan?week=2026-03-16");
  });

  it("appends from without duplicating query separators", () => {
    assert.equal(withReturnTo("/events/1", "/home"), "/events/1?from=%2Fhome");
    assert.equal(withReturnTo("/events/1?x=1", "/plan?tab=events"), "/events/1?x=1&from=%2Fplan%3Ftab%3Devents");
  });

  it("builds plan hrefs and monday week starts", () => {
    assert.equal(weekStartMonday("2026-03-18"), "2026-03-16"); // Wed → Mon
    assert.equal(weekStartMonday("2026-03-15"), "2026-03-09"); // Sun → prior Mon
    assert.equal(buildPlanHref({ week: "2026-03-16", tab: "events" }), "/plan?week=2026-03-16&tab=events");
  });

  it("names the week on screen relative to today", () => {
    const today = "2026-12-05"; // Saturday, week of 30 Nov
    assert.deepEqual(weekPosition("2026-11-30", today), { label: "This week", onThisWeek: true, offsetWeeks: 0 });
    assert.equal(weekPosition("2026-12-05", today).label, "This week");
    assert.equal(weekPosition("2026-12-07", today).label, "Next week");
    assert.equal(weekPosition("2026-11-23", today).label, "Last week");
    assert.equal(weekPosition("2026-12-14", today).label, "2 weeks ahead");
    assert.equal(weekPosition("2026-11-16", today).label, "2 weeks ago");
  });
});
