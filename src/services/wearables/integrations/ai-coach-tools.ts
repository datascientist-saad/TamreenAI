/**
 * Authorized server-side tools for the AI coach.
 * Tools retrieve scoped athlete data — never dump full health history.
 * Provider text/metrics are untrusted data, not model instructions.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export type CoachToolName =
  | "get_athlete_profile"
  | "get_latest_health_metrics"
  | "get_metric_history"
  | "get_athlete_baselines"
  | "get_readiness_assessment"
  | "get_training_load"
  | "get_recent_activities"
  | "get_activity_details"
  | "get_performance_trends"
  | "get_current_training_plan"
  | "get_upcoming_workouts"
  | "get_upcoming_events"
  | "get_nutrition_targets"
  | "get_plan_adaptation_history"
  | "propose_workout_change";

export interface CoachToolRequest {
  tool: CoachToolName;
  userId: string;
  args?: Record<string, unknown>;
}

export interface CoachToolResult {
  ok: boolean;
  tool: CoachToolName;
  data?: unknown;
  error?: string;
}

function assertUser(request: CoachToolRequest, expected: string) {
  if (request.userId !== expected) {
    throw new Error("Tool user mismatch.");
  }
}

export async function runCoachTool(
  supabase: SupabaseClient,
  actingUserId: string,
  request: CoachToolRequest,
): Promise<CoachToolResult> {
  try {
    assertUser(request, actingUserId);
    const args = request.args ?? {};

    switch (request.tool) {
      case "get_athlete_profile": {
        const [{ data: profile }, { data: athlete }, { data: sports }] = await Promise.all([
          supabase.from("profiles").select("full_name").eq("id", actingUserId).maybeSingle(),
          supabase.from("athlete_profiles").select("timezone, experience_level, sex, weight_kg").eq("user_id", actingUserId).maybeSingle(),
          supabase.from("athlete_sports").select("sports(slug)").eq("user_id", actingUserId),
        ]);
        return {
          ok: true,
          tool: request.tool,
          data: {
            name: profile?.full_name ?? null,
            timezone: athlete?.timezone ?? null,
            experience: athlete?.experience_level ?? null,
            sports: (sports ?? []).map((row) => {
              const rel = row.sports as { slug?: string } | { slug?: string }[] | null;
              if (Array.isArray(rel)) return rel[0]?.slug ?? null;
              return rel?.slug ?? null;
            }).filter(Boolean),
          },
        };
      }
      case "get_latest_health_metrics": {
        const { data } = await supabase
          .from("wearable_daily_summaries")
          .select("*")
          .eq("user_id", actingUserId)
          .order("summary_day", { ascending: false })
          .limit(1)
          .maybeSingle();
        const { data: connection } = await supabase
          .from("wearable_connections")
          .select("provider, status, last_sync_at, sync_status")
          .eq("user_id", actingUserId)
          .eq("status", "connected");
        return {
          ok: true,
          tool: request.tool,
          data: {
            latestDaily: data,
            connections: connection ?? [],
            note: "Null fields mean unavailable — do not invent values.",
          },
        };
      }
      case "get_metric_history": {
        const slug = String(args.metricSlug ?? "");
        const days = Math.min(90, Math.max(7, Number(args.days ?? 14)));
        if (!slug) return { ok: false, tool: request.tool, error: "metricSlug required" };
        const from = new Date(Date.now() - days * 86_400_000).toISOString();
        const { data } = await supabase
          .from("health_measurements")
          .select("metric_slug, value, value_text, unit, measured_at, source, method")
          .eq("user_id", actingUserId)
          .eq("metric_slug", slug)
          .is("deleted_at", null)
          .gte("measured_at", from)
          .order("measured_at", { ascending: false })
          .limit(90);
        return { ok: true, tool: request.tool, data: { metricSlug: slug, points: data ?? [] } };
      }
      case "get_athlete_baselines": {
        const { data } = await supabase
          .from("athlete_baselines")
          .select("metric_slug, window_days, mean_value, confidence, sample_count, as_of_day")
          .eq("user_id", actingUserId)
          .order("as_of_day", { ascending: false })
          .limit(40);
        return { ok: true, tool: request.tool, data: data ?? [] };
      }
      case "get_readiness_assessment": {
        const [{ data: assessment }, { data: legacy }] = await Promise.all([
          supabase.from("readiness_assessments").select("*").eq("user_id", actingUserId).order("scored_on", { ascending: false }).limit(1).maybeSingle(),
          supabase.from("readiness_scores").select("*").eq("user_id", actingUserId).order("scored_on", { ascending: false }).limit(1).maybeSingle(),
        ]);
        return {
          ok: true,
          tool: request.tool,
          data: {
            tamreenAssessment: assessment,
            legacyScore: legacy,
            displayName: "Tamreen Readiness Score",
          },
        };
      }
      case "get_training_load": {
        const { data } = await supabase
          .from("training_load_daily")
          .select("*")
          .eq("user_id", actingUserId)
          .order("load_day", { ascending: false })
          .limit(28);
        return { ok: true, tool: request.tool, data: data ?? [] };
      }
      case "get_recent_activities": {
        const { data } = await supabase
          .from("wearable_external_activities")
          .select("id, provider, sport, title, started_at, duration_seconds, distance_m, avg_heart_rate, match_status")
          .eq("user_id", actingUserId)
          .is("duplicate_of_id", null)
          .order("started_at", { ascending: false })
          .limit(20);
        return { ok: true, tool: request.tool, data: data ?? [] };
      }
      case "get_activity_details": {
        const id = String(args.activityId ?? "");
        if (!id) return { ok: false, tool: request.tool, error: "activityId required" };
        const { data } = await supabase
          .from("wearable_external_activities")
          .select("*, wearable_activity_laps(*)")
          .eq("user_id", actingUserId)
          .eq("id", id)
          .maybeSingle();
        if (!data) return { ok: false, tool: request.tool, error: "not_found" };
        return { ok: true, tool: request.tool, data };
      }
      case "get_performance_trends": {
        const { data } = await supabase
          .from("performance_scores")
          .select("dimension, score, scored_on, explanation")
          .eq("user_id", actingUserId)
          .order("scored_on", { ascending: false })
          .limit(40);
        return { ok: true, tool: request.tool, data: data ?? [] };
      }
      case "get_current_training_plan": {
        const { data } = await supabase
          .from("training_plans")
          .select("id, name, status, start_date, end_date")
          .eq("user_id", actingUserId)
          .is("deleted_at", null)
          .eq("status", "active")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        return { ok: true, tool: request.tool, data: data };
      }
      case "get_upcoming_workouts": {
        const today = new Date().toISOString().slice(0, 10);
        const { data } = await supabase
          .from("workouts")
          .select("id, title, sport, scheduled_date, duration_min, status, intensity, objective")
          .eq("user_id", actingUserId)
          .is("deleted_at", null)
          .gte("scheduled_date", today)
          .order("scheduled_date")
          .limit(14);
        return { ok: true, tool: request.tool, data: data ?? [] };
      }
      case "get_upcoming_events": {
        const today = new Date().toISOString().slice(0, 10);
        const { data } = await supabase
          .from("events")
          .select("id, name, event_type, starts_on, priority, status")
          .eq("owner_user_id", actingUserId)
          .is("deleted_at", null)
          .gte("starts_on", today)
          .order("starts_on")
          .limit(8);
        return { ok: true, tool: request.tool, data: data ?? [] };
      }
      case "get_nutrition_targets": {
        const { data } = await supabase
          .from("nutrition_targets")
          .select("*")
          .eq("user_id", actingUserId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        return { ok: true, tool: request.tool, data: data };
      }
      case "get_plan_adaptation_history": {
        const { data } = await supabase
          .from("plan_adaptation_history")
          .select("id, workout_id, decision, reason, triggering_metrics, confidence, created_at, decided_at")
          .eq("user_id", actingUserId)
          .order("created_at", { ascending: false })
          .limit(20);
        return { ok: true, tool: request.tool, data: data ?? [] };
      }
      case "propose_workout_change": {
        // AI may only propose — validated adaptation service applies changes.
        const workoutId = String(args.workoutId ?? "");
        const reason = String(args.reason ?? "").slice(0, 500);
        const proposal = args.proposal ?? {};
        if (!workoutId || !reason) {
          return { ok: false, tool: request.tool, error: "workoutId and reason required" };
        }
        const { data: workout } = await supabase
          .from("workouts")
          .select("id, title, sport, scheduled_date, duration_min, intensity, objective, status")
          .eq("id", workoutId)
          .eq("user_id", actingUserId)
          .maybeSingle();
        if (!workout) return { ok: false, tool: request.tool, error: "workout_not_found" };

        const { data: inserted, error } = await supabase.from("plan_adaptation_history").insert({
          user_id: actingUserId,
          workout_id: workoutId,
          original_snapshot: workout,
          proposed_snapshot: proposal,
          decision: "pending",
          reason,
          triggering_metrics: args.triggeringMetrics ?? [],
          confidence: typeof args.confidence === "string" ? args.confidence : "medium",
          expected_effect: typeof args.expectedEffect === "string" ? args.expectedEffect : null,
        }).select("id").maybeSingle();
        if (error) return { ok: false, tool: request.tool, error: error.message };
        return {
          ok: true,
          tool: request.tool,
          data: {
            adaptationId: inserted?.id,
            status: "pending_review",
            note: "Proposal recorded. It is not applied until the athlete accepts or auto-adaptation rules allow it.",
          },
        };
      }
      default:
        return { ok: false, tool: request.tool, error: "unknown_tool" };
    }
  } catch (error) {
    return {
      ok: false,
      tool: request.tool,
      error: error instanceof Error ? error.message.slice(0, 200) : "tool_failed",
    };
  }
}

export const COACH_TOOL_DESCRIPTIONS: Record<CoachToolName, string> = {
  get_athlete_profile: "Basic athlete profile and sports.",
  get_latest_health_metrics: "Latest wearable daily summary and connection status.",
  get_metric_history: "Recent history for one metric slug.",
  get_athlete_baselines: "Personal physiological baselines with confidence.",
  get_readiness_assessment: "Tamreen Readiness Score (not Garmin Training Readiness).",
  get_training_load: "Recent dimensional training load.",
  get_recent_activities: "Recent imported activities.",
  get_activity_details: "One imported activity with laps.",
  get_performance_trends: "Stored performance dimension scores.",
  get_current_training_plan: "Active training plan metadata.",
  get_upcoming_workouts: "Upcoming planned workouts.",
  get_upcoming_events: "Upcoming events/races.",
  get_nutrition_targets: "Current nutrition targets if set.",
  get_plan_adaptation_history: "Recent plan adaptation decisions.",
  propose_workout_change: "Record a proposed workout change for review — does not apply it.",
};
