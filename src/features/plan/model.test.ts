import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dayHeading, isNilProposedChange, readProposedChange, restDayMobility } from "./model";

describe("plan day headings and rest-day mobility", () => {
  it("keeps the weekday and date instead of replacing them with Today", () => {
    const heading = dayHeading("2026-12-05");
    assert.match(heading, /Saturday/);
    assert.match(heading, /5/);
    assert.match(heading, /Dec/);
  });

  it("suggests three mobility moves and rotates them by date", () => {
    const saturday = restDayMobility("2026-12-05");
    const sunday = restDayMobility("2026-12-06");
    assert.equal(saturday.length, 3);
    assert.ok(saturday.every((move) => move.name.length > 0 && move.dose.length > 0));
    assert.notDeepEqual(saturday.map((move) => move.name), sunday.map((move) => move.name));
  });
});

describe("nil proposed changes", () => {
  it("hides unchanged missed-session rows and blank date rows", () => {
    const unchanged = readProposedChange({
      title: "Endurance ride",
      date: "2026-12-05",
      sport: "cycling",
      durationMin: 60,
      intensity: "easy",
      why: "Unchanged. Missing one session does not rewrite the key sessions around it.",
    }, 0, "Endurance swim was missed.");
    assert.equal(isNilProposedChange(unchanged), true);

    const blank = readProposedChange({ title: "Long run" }, 1, "Endurance swim was missed.");
    assert.equal(blank.fromDate, "—");
    assert.equal(blank.toDate, "—");
    assert.equal(isNilProposedChange(blank), true);

    const stays = readProposedChange({
      title: "Upper-body strength",
      date: "2026-10-12",
      durationMin: 40,
      intensity: "moderate",
      why: "Upper-body work stays, because it does not compete with the easy run.",
    }, 2, "");
    assert.equal(isNilProposedChange(stays), true);
  });

  it("keeps a real move and a shortened replacement", () => {
    const move = readProposedChange({
      title: "Long run",
      fromDate: "2026-12-02",
      toDate: "2026-12-04",
      reason: "Moved to respect recovery.",
    }, 0, "");
    assert.equal(isNilProposedChange(move), false);

    const easy = readProposedChange({
      date: "2026-10-11",
      title: "Easy aerobic run",
      durationMin: 45,
      intensity: "easy",
      why: "A shortened easy run replaces the missed long run.",
    }, 1, "");
    assert.equal(isNilProposedChange(easy), false);
    assert.equal(easy.fromDate, "2026-10-11");
    assert.equal(easy.toDate, "2026-10-11");
    assert.equal(easy.toDurationMin, 45);
    assert.equal(easy.fromDurationMin, null);
  });
});
