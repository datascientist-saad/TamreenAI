/**
 * Wearable-aware nutrition adjustments.
 * Treats wearable energy expenditure as an estimate — never exact food intake.
 * Avoids double-counting workout calories already included in active calories.
 */

import {
  computeDailyTargets,
  type CalorieInput,
  type MacroTargets,
} from "@/services/nutrition/calories";

export interface WearableNutritionContext {
  activeCalories?: number | null;
  bmrCalories?: number | null;
  completedExerciseKcal?: number | null;
  plannedExerciseKcal?: number | null;
  bodyWeightKg?: number | null;
  hydrationMl?: number | null;
  longEnduranceDay?: boolean;
  strengthDay?: boolean;
  raceDay?: boolean;
}

export function nutritionFromWearables(
  base: CalorieInput,
  wearable: WearableNutritionContext,
): MacroTargets {
  const input: CalorieInput = { ...base };

  if (wearable.bodyWeightKg != null && wearable.bodyWeightKg > 0) {
    input.weightKg = wearable.bodyWeightKg;
  }

  // Prefer completed session energy when present. If daily active calories already
  // include workouts, mark exerciseAlreadyCounted to avoid double counting.
  if (wearable.completedExerciseKcal != null) {
    input.completedExerciseKcal = wearable.completedExerciseKcal;
    if (wearable.activeCalories != null && wearable.activeCalories >= wearable.completedExerciseKcal) {
      input.exerciseAlreadyCounted = true;
      // Use active calories as the broader movement context via day type only.
    }
  } else if (wearable.activeCalories != null && wearable.activeCalories > 0) {
    // Use a conservative fraction of active calories as exercise estimate when
    // no session calories exist — still an estimate.
    input.completedExerciseKcal = Math.round(wearable.activeCalories * 0.5);
    input.exerciseAlreadyCounted = false;
  }

  if (wearable.raceDay) input.dayType = "race";
  else if (wearable.longEnduranceDay) input.dayType = "training";
  else if (wearable.strengthDay && input.dayType === "rest") input.dayType = "training";

  const targets = computeDailyTargets(input);

  // Carb bias on long endurance / race days when data supports it
  if (wearable.longEnduranceDay || wearable.raceDay) {
    const carbs = Math.round(targets.carbsG * 1.1);
    const protein = targets.proteinG;
    const fat = Math.max(30, targets.fatG - Math.round((carbs - targets.carbsG) * 0.3));
    return {
      ...targets,
      carbsG: carbs,
      fatG: fat,
      proteinG: protein,
      explanation: `${targets.explanation} Wearable context suggested higher carbohydrate availability for endurance demand. Active calories are estimates, not intake.`,
      limitations: [
        ...targets.limitations,
        "Wearable energy expenditure is an estimate.",
        "Do not compensate calorie-for-calorie for every recorded kcal.",
      ],
      factors: [
        ...targets.factors,
        {
          label: "Wearable energy",
          detail: wearable.activeCalories != null
            ? `Active calories estimate ${Math.round(wearable.activeCalories)} kcal.`
            : "No active calorie estimate available.",
        },
      ],
      hydrationMl: wearable.hydrationMl ?? targets.hydrationMl,
    };
  }

  if (wearable.strengthDay) {
    return {
      ...targets,
      proteinG: Math.max(targets.proteinG, Math.round(input.weightKg * 1.6)),
      explanation: `${targets.explanation} Strength day: protein floor applied from body mass when wearable/manual weight exists.`,
      hydrationMl: wearable.hydrationMl ?? targets.hydrationMl,
      limitations: [
        ...targets.limitations,
        "Wearable energy expenditure is an estimate.",
      ],
    };
  }

  return {
    ...targets,
    hydrationMl: wearable.hydrationMl ?? targets.hydrationMl,
    limitations: [
      ...targets.limitations,
      ...(wearable.activeCalories != null ? ["Wearable energy expenditure is an estimate."] : []),
    ],
  };
}
