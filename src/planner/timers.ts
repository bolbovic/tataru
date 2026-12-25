import type { PlannerState, TimerKind } from "./types.ts";

export const TIMER_TEMPLATES: Record<TimerKind, string> = {
  squadron: "Squadron mission",
  retainer: "Retainer exploration",
  map: "Timeworn map",
  custom: "Custom timer",
};

export const TIMER_HOUR = 3_600_000;

export function timerStarts(state: PlannerState) {
  const starts = new Map<string, number>();
  for (const [id, time] of Object.entries(state.completions)) {
    if (!id.startsWith("timers/")) continue;
    const timer = id.split("/")[2];
    starts.set(timer, Math.max(starts.get(timer) ?? 0, time));
  }
  return starts;
}
