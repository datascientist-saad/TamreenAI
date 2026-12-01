"use client";

import { HomeDashboard } from "@/features/dashboard/home-dashboard";

export function HomePreviewClient() {
  return (
    <div className="min-h-screen bg-paper pb-16">
      <HomeDashboard
        name="Saad"
        hour={9}
        today="2026-11-29"
        isDemo
        todayWorkouts={[
          {
            id: "w1",
            sport: "running",
            title: "Tempo run · 8 km",
            duration_min: 50,
            objective: "Hold threshold pace with controlled breathing.",
            why_text: "Builds race-specific endurance for the half.",
            status: "planned",
            intensity: "hard",
            camera: false,
          },
          {
            id: "w2",
            sport: "strength",
            title: "Lower body strength",
            duration_min: 40,
            objective: "Squat focus, keep knee tracking clean.",
            why_text: null,
            status: "planned",
            intensity: "moderate",
            camera: true,
          },
        ]}
        weekWorkouts={[
          { id: "w1", scheduled_date: "2026-11-29", sport: "running", title: "Tempo run", duration_min: 50, status: "planned" },
          { id: "w2", scheduled_date: "2026-11-29", sport: "strength", title: "Lower body", duration_min: 40, status: "planned" },
          { id: "w3", scheduled_date: "2026-11-30", sport: "cycling", title: "Endurance ride", duration_min: 75, status: "planned" },
          { id: "w4", scheduled_date: "2026-12-01", sport: "swimming", title: "Technique swim", duration_min: 45, status: "planned" },
          { id: "w5", scheduled_date: "2026-12-02", sport: "running", title: "Easy run", duration_min: 40, status: "planned" },
          { id: "w6", scheduled_date: "2026-12-03", sport: "strength", title: "Upper pull", duration_min: 35, status: "planned" },
          { id: "w7", scheduled_date: "2026-12-04", sport: "brick", title: "Bike-run brick", duration_min: 90, status: "planned" },
        ]}
        readiness={{
          overall: 78,
          explanation: "Sleep and recovery are solid. Muscle fatigue is moderate after yesterday's strength work.",
          sleep: 82,
          recovery: 76,
          recent_load: 64,
          muscle_fatigue: 58,
          cardio_fatigue: 70,
          train_recommendation: "train_as_planned",
          scored_on: "2026-11-29",
          blocked_for_safety: false,
        }}
        scores={[
          { dimension: "overall", score: 72, explanation: "Balanced hybrid progress this block." },
          { dimension: "running", score: 74, explanation: "Tempo sessions are landing." },
          { dimension: "strength", score: 68, explanation: "Squat progressing steadily." },
          { dimension: "cycling", score: 71, explanation: "FTP hold improving." },
          { dimension: "consistency", score: 80, explanation: "8 of 10 sessions completed." },
        ]}
        points={[
          { day: "11-23", load: 42 },
          { day: "11-24", load: 58 },
          { day: "11-25", load: 35 },
          { day: "11-26", load: 70 },
          { day: "11-27", load: 48 },
          { day: "11-28", load: 62 },
          { day: "11-29", load: 20 },
        ]}
        target={55}
        event={{ id: "e1", event_type: "half_marathon", name: "Doha Half Marathon", days: 18, priority: "primary", phase: "build" }}
        events={[
          { id: "e1", event_type: "half_marathon", name: "Doha Half Marathon", days: 18, priority: "primary", phase: "build" },
        ]}
        insight={{
          id: "i1",
          title: "Shift Thursday swim earlier",
          body: "Your Friday brick needs fresher legs. Moving the swim keeps volume while protecting race-prep quality.",
          factors: [
            { label: "Load", detail: "Week load is near the upper band." },
            { label: "Event", detail: "Primary race is 18 days out." },
          ],
          proposed_changes: [
            {
              id: "c1",
              title: "Technique swim",
              fromDate: "2026-12-01",
              toDate: "2026-11-30",
              reason: "Protect Friday brick quality",
              impact: "Same volume, earlier recovery window.",
            },
          ],
        }}
        conflict={null}
        whoop={{
          status: "connected",
          metrics: [
            {
              cycleId: 1,
              day: "2026-11-29",
              recoveryScore: 74,
              restingHeartRate: 48,
              hrvRmssdMilli: 62,
              spo2Percentage: 97,
              skinTempCelsius: 33.2,
              userCalibrating: false,
              recoveryState: "SCORED",
              strain: 12.4,
              kilojoule: 4200,
              averageHeartRate: 118,
              maxHeartRate: 168,
              strainState: "SCORED",
              sleepPerformancePercentage: 88,
              sleepEfficiencyPercentage: 91,
              sleepConsistencyPercentage: 84,
              respiratoryRate: 14.1,
              asleepMilli: 7.2 * 3_600_000,
              inBedMilli: 7.8 * 3_600_000,
              sleepState: "SCORED",
              sleepIsNap: false,
            },
          ],
        }}
        garmin={{
          connection: {
            status: "connected",
            syncStatus: "idle",
            mode: "oauth",
            lastSyncAt: "2026-11-29T05:12:00Z",
            lastSyncAttemptAt: "2026-11-29T05:12:00Z",
            lastError: null,
            externalAthleteId: "demo",
            grantedScopes: [],
            capabilities: {
              healthSync: true,
              activitySync: true,
              workoutExport: false,
              coursesExport: false,
              liveStreaming: false,
              historicalBackfill: false,
              pushDelivery: true,
              pullDelivery: false,
              metricCategories: ["cardiovascular", "sleep", "recovery"],
            },
            connectedAt: "2026-10-01T00:00:00Z",
          },
          daily: {
            resting_heart_rate: 49,
            body_battery_highest: 78,
            stress_avg: 32,
            steps: 4200,
            active_calories: 610,
          },
          sleep: {
            overnight_hrv_ms: 58,
            sleep_score: 84,
            duration_seconds: 7.1 * 3600,
          },
          recentActivities: [
            {
              id: "a1",
              sport: "running",
              title: "Morning run",
              started_at: "2026-11-28T05:40:00Z",
              duration_seconds: 2700,
              payload_meta: { deviceName: "Forerunner 965" },
            },
          ],
          readinessAssessment: null,
          deviceName: "Forerunner 965",
        }}
        strava={{
          connection: {
            status: "connected",
            lastSyncAt: "2026-11-28T18:00:00Z",
            connectedAt: "2026-09-01T00:00:00Z",
            athleteId: "123",
            athleteName: "Saad",
          },
        }}
        primaryGoal={{ slug: "improve_half", name: "Improve half marathon" }}
        hasPlan
      />
    </div>
  );
}
