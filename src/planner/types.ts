export type ModuleId =
  | "societies"
  | "saucer"
  | "duties"
  | "deliveries"
  | "timers";
export type TimerKind = "squadron" | "retainer" | "map" | "custom";
export interface ActivityTimer {
  kind: TimerKind;
  name: string;
  hours: number;
  paused?: boolean;
}
export type Preset = "minimum" | "optimized" | "full";
export type CactpotRegion = "japan" | "northAmerica" | "europe" | "oceania";
export type SocietyPriority = "fewer-stops" | "one-by-one" | "simultaneously";
export type SocietyOrder = "oldest" | "closest";
export interface ModuleSettings {
  enabled: boolean;
  preset: Preset;
  overrides: Record<string, boolean>;
  minutes: Record<string, number>;
}
export interface Reputation {
  unlocked: boolean;
  rank: number;
  points: number;
}
export interface Progress {
  rank: number;
  points: number;
}

export interface CompletionEntry {
  id: string;
  module: ModuleId;
  goal: string;
  title: string;
  detail: string;
  progress?: {
    before: Progress;
    after: Progress;
    gain?: number;
    rankUp?: boolean;
  };
}

export interface PlannerState {
  expansion: number;
  modules: Record<Exclude<ModuleId, "timers">, ModuleSettings> & {
    timers?: ModuleSettings;
  };
  societies: Record<string, Reputation>;
  unlocks: Record<string, boolean>;
  deliveries: Record<string, { rank: number; points: number }>;
  journalDeadline: number;
  completions: Record<string, number>;
  activityTimers?: Record<string, ActivityTimer>;
  cactpotRegion?: CactpotRegion;
  recentCompletions?: CompletionEntry[];
  societyPriority?: SocietyPriority;
  societyOrder?: SocietyOrder;
  societyMountsFirst?: boolean;
  societyPlan?: {
    reset: number;
    preset: Preset;
    priority?: SocietyPriority;
    order?: SocietyOrder;
    mountsFirst?: boolean;
    ids: string[];
  };
  societyUndoStops?: { reset: number; societies: string[] };
}
export interface Task {
  id: string;
  module: ModuleId;
  goal: string;
  title: string;
  detail: string;
  minutes: number;
  deadline: number;
  status: "late" | "urgent" | "normal";
  blocked?: string;
  dependsOn?: string[];
  link?: string;
}
export interface Goal {
  id: string;
  module: ModuleId;
  title: string;
  minutes: number;
  expansion: number;
  preset: Preset;
  period: "day" | "week" | "journal";
  count: number;
  unlock?: boolean;
  link?: string;
}
export interface Society {
  id: string;
  name: string;
  expansion: number;
  npc: string;
  location: string;
  gain: number;
  maxRank: number;
  // Highest reputation rank required by this society's mounts. Defaults to maxRank.
  mountRank?: number;
  minRank?: number;
  givers?: string[];
  gains?: number[];
  rankNpc?: string;
  rankNpcs?: string[];
}
