"use client";

import { useState } from "react";

const BODY_AREAS = [
  "Chest",
  "Shoulders",
  "Upper back",
  "Lower back",
  "Arms",
  "Core",
  "Quads",
  "Hamstrings",
  "Glutes",
  "Calves",
  "Other",
];

export function PostWorkoutFeedback({ concise = true }: { concise?: boolean }) {
  const [pain, setPain] = useState(false);
  return (
    <fieldset className="grid gap-3 rounded-2xl border border-line bg-paper p-4">
      <legend className="px-1 text-sm font-bold">After the session</legend>
      <label className="flex items-center gap-2 font-medium">
        <input className="h-5 w-5" name="completedAsPlanned" type="checkbox" defaultChecked />
        I completed the planned workout
      </label>
      <label>
        How difficult was the workout?
        <select name="difficultyLabel" defaultValue="moderate">
          <option value="easy">Easy</option>
          <option value="moderate">Moderate</option>
          <option value="hard">Hard</option>
          <option value="very_hard">Very hard</option>
        </select>
      </label>
      <input type="hidden" name="difficulty" id="difficulty-mirror" value="5" />
      <label>
        How do you feel?
        <select name="feeling" defaultValue="okay">
          <option value="exhausted">Exhausted</option>
          <option value="okay">Okay</option>
          <option value="good">Good</option>
          <option value="great">Great</option>
        </select>
      </label>
      {!concise ? (
        <label>
          Fatigue now (1–5)
          <input name="fatigueAfter" inputMode="numeric" defaultValue="3" min={1} max={5} />
        </label>
      ) : (
        <input type="hidden" name="fatigueAfter" value="3" />
      )}
      <label className="flex items-center gap-2 font-medium">
        <input
          className="h-5 w-5"
          name="painReported"
          type="checkbox"
          checked={pain}
          onChange={(event) => setPain(event.target.checked)}
        />
        Unusual soreness or pain
      </label>
      {pain ? (
        <div className="grid gap-2">
          <p className="text-xs text-muted">Ordinary muscle soreness is fine. Mark pain separately if something feels wrong.</p>
          <label>
            Soreness areas (optional)
            <select name="sorenessAreas" multiple className="min-h-24">
              {BODY_AREAS.map((area) => <option key={area} value={area}>{area}</option>)}
            </select>
          </label>
          <label>
            Pain areas (optional)
            <select name="painAreas" multiple className="min-h-24">
              {BODY_AREAS.map((area) => <option key={area} value={area}>{area}</option>)}
            </select>
          </label>
        </div>
      ) : null}
      <label>
        Notes
        <textarea name="athleteFeedback" placeholder="Optional — what should Tamreen know next?" />
      </label>
      <p className="text-xs text-muted">
        Pain reports keep later recommendations conservative. This is not a medical assessment — do not train through concerning pain.
      </p>
    </fieldset>
  );
}

export function feedbackFromForm(formData: FormData) {
  const difficultyLabel = String(formData.get("difficultyLabel") || "");
  const labelToScore: Record<string, number> = {
    easy: 3,
    moderate: 5,
    hard: 7,
    very_hard: 9,
  };
  const sorenessAreas = formData.getAll("sorenessAreas").map(String).filter(Boolean);
  const painAreas = formData.getAll("painAreas").map(String).filter(Boolean);
  return {
    completedAsPlanned: formData.get("completedAsPlanned") === "on",
    difficulty: formData.get("difficulty")
      ? Number(formData.get("difficulty"))
      : (labelToScore[difficultyLabel] ?? null),
    difficultyLabel: difficultyLabel || null,
    feeling: String(formData.get("feeling") || "") || null,
    fatigueAfter: formData.get("fatigueAfter") ? Number(formData.get("fatigueAfter")) : null,
    painReported: formData.get("painReported") === "on",
    sorenessAreas,
    painAreas,
    athleteFeedback: String(formData.get("athleteFeedback") || "").trim(),
  };
}
