import type { EventPriority } from "@/services/events/catalog";

export type PromotableEvent = {
  id: string;
  name: string;
  startsOn: string;
  priority: EventPriority;
  status?: string | null;
};

/**
 * After an event is logged complete, pick the next remaining active event to become primary.
 * Preference: soonest secondary, then soonest practice, then soonest other active event.
 * Returns null when nothing remains — callers should fall back to the onboarding primary goal.
 */
export function pickNextPrimaryAfterCompletion(
  remaining: PromotableEvent[],
  completedEventId: string,
): PromotableEvent | null {
  const active = remaining
    .filter((event) => event.id !== completedEventId)
    .filter((event) => {
      const status = event.status ?? "active";
      return status === "active" || status === "planned";
    })
    .slice()
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn));

  if (!active.length) return null;

  const secondary = active.find((event) => event.priority === "secondary");
  if (secondary) return secondary;

  const practice = active.find((event) => event.priority === "practice");
  if (practice) return practice;

  return active[0] ?? null;
}
