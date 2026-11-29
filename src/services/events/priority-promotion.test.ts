import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pickNextPrimaryAfterCompletion } from "./priority-promotion";

describe("pickNextPrimaryAfterCompletion", () => {
  it("promotes the soonest secondary after a primary completes", () => {
    const next = pickNextPrimaryAfterCompletion(
      [
        { id: "done", name: "A", startsOn: "2026-11-01", priority: "primary", status: "completed" },
        { id: "b", name: "B", startsOn: "2026-12-10", priority: "secondary", status: "active" },
        { id: "c", name: "C", startsOn: "2026-12-01", priority: "secondary", status: "active" },
      ],
      "done",
    );
    assert.equal(next?.id, "c");
  });

  it("prefers secondary over practice", () => {
    const next = pickNextPrimaryAfterCompletion(
      [
        { id: "done", name: "A", startsOn: "2026-11-01", priority: "primary", status: "completed" },
        { id: "p", name: "Practice", startsOn: "2026-11-20", priority: "practice", status: "active" },
        { id: "s", name: "Secondary", startsOn: "2026-12-01", priority: "secondary", status: "active" },
      ],
      "done",
    );
    assert.equal(next?.id, "s");
  });

  it("returns null when no remaining events — onboarding goal should take over", () => {
    const next = pickNextPrimaryAfterCompletion(
      [{ id: "done", name: "A", startsOn: "2026-11-01", priority: "primary", status: "completed" }],
      "done",
    );
    assert.equal(next, null);
  });

  it("ignores cancelled events", () => {
    const next = pickNextPrimaryAfterCompletion(
      [
        { id: "done", name: "A", startsOn: "2026-11-01", priority: "primary", status: "completed" },
        { id: "x", name: "Cancelled", startsOn: "2026-11-15", priority: "secondary", status: "cancelled" },
        { id: "y", name: "Keep", startsOn: "2026-12-01", priority: "practice", status: "active" },
      ],
      "done",
    );
    assert.equal(next?.id, "y");
  });
});
