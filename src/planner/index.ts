import {
  DEFAULT_CACTPOT_REGION,
  GOALS,
  JUMBO_CACTPOT_DRAWS,
  MODULES,
} from "./catalog.ts";
import { jobHint } from "./profile.ts";
import { SOCIETIES } from "./societies.ts";
import { TIMER_HOUR, timerStarts } from "./timers.ts";
import type {
  CactpotRegion,
  CompletionEntry,
  Goal,
  ModuleId,
  ModuleSettings,
  PlannerState,
  Preset,
  Progress,
  Society,
  Task,
} from "./types.ts";

export * from "./types.ts";
export * from "./catalog.ts";
export { SOCIETIES };

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const WEEK = 7 * DAY;
const WEEK_ANCHOR = Date.UTC(1970, 0, 6, 8);
const PRESETS: Preset[] = ["minimum", "optimized", "full"];

function periodEnd(now: number, anchor: number, length: number) {
  return anchor + (Math.floor((now - anchor) / length) + 1) * length;
}
export const dailyReset = (now: number) =>
  periodEnd(now, 15 * 60 * MINUTE, DAY);
export const weeklyReset = (now: number) => periodEnd(now, WEEK_ANCHOR, WEEK);
function jumboCactpotReset(
  now: number,
  region: CactpotRegion = DEFAULT_CACTPOT_REGION,
) {
  // January 3, 1970 was a Saturday. The North American draw falls on Sunday in UTC.
  const { utcDay, utcHour } = JUMBO_CACTPOT_DRAWS[region];
  return periodEnd(now, Date.UTC(1970, 0, utcDay, utcHour), WEEK);
}
export const rankThreshold = (rank: number) =>
  [0, 150, 360, 510, 720, 990, 1320, 1730][rank] ?? 0;
export const deliveryThreshold = (rank: number) =>
  [0, 90, 480, 780, 1080][rank] ?? 0;
const deliveryGain = (rank: number) => [0, 30, 80, 130, 180][rank] ?? 0;

export function defaultState(): PlannerState {
  const modules = {} as Record<ModuleId, ModuleSettings>;
  for (const { id } of MODULES) {
    modules[id] = {
      enabled: false,
      preset: "optimized",
      overrides: {},
      minutes: {},
    };
  }
  return {
    expansion: 0,
    modules,
    societies: {},
    deliveries: {},
    unlocks: {},
    journalDeadline: 0,
    completions: {},
  };
}

interface Candidate extends Task {
  priority: number;
  gain?: number;
  rankUp?: boolean;
}

function candidate(
  state: PlannerState,
  module: ModuleId,
  goal: string,
  key: string,
  title: string,
  detail: string,
  duration: number,
  deadline: number,
  now: number,
): Candidate {
  const override = state.modules[module]?.minutes[goal];
  const minutes =
    override !== undefined && Number.isFinite(override) && override > 0
      ? override
      : duration;
  const slack = deadline - now - minutes * MINUTE;
  return {
    module,
    goal,
    id: [module, deadline, goal, key].join("/"),
    title,
    detail,
    minutes,
    deadline,
    status: slack < 0 ? "late" : slack <= 30 * MINUTE ? "urgent" : "normal",
    priority: slack,
  };
}

function eligible(state: PlannerState, goal: Goal) {
  const settings = state.modules[goal.module];
  if (!settings) return false;
  const selected =
    settings.overrides[goal.id] ??
    PRESETS.indexOf(settings.preset) >= PRESETS.indexOf(goal.preset);
  return (
    selected &&
    state.expansion >= goal.expansion &&
    (!goal.unlock || state.unlocks[goal.id])
  );
}

const PICK_UP_JOURNAL = "journal-pickup";
const HAND_IN_JOURNAL = "journal-hand-in";
const journalTaskId = (deadline: number, goal: string) =>
  `duties/${deadline}/${goal}/1`;

function journalTasks(
  state: PlannerState,
  goal: Goal,
  now: number,
): Candidate[] {
  const nextReset = weeklyReset(now);
  const pickedUpThisWeek =
    journalTaskId(nextReset, PICK_UP_JOURNAL) in state.completions;
  const pickedUpLastWeek =
    journalTaskId(nextReset - WEEK, PICK_UP_JOURNAL) in state.completions;
  // Journals expire two resets after their issue week's Tuesday, even after a late pickup.
  const deadline = pickedUpThisWeek
    ? nextReset + WEEK
    : pickedUpLastWeek
      ? nextReset
      : (state.journalDeadline ?? 0);
  const active =
    deadline > now &&
    !(journalTaskId(deadline, HAND_IN_JOURNAL) in state.completions);
  const tasks: Candidate[] = [];
  const location = "Khloe Aliapoh · Idyllshire (5.7, 6.1)";
  if (!pickedUpThisWeek) {
    const pickup = candidate(
      state,
      "duties",
      PICK_UP_JOURNAL,
      "1",
      "Pick up Wondrous Tails",
      location,
      2,
      nextReset,
      now,
    );
    if (active) pickup.blocked = "Finish your current journal first";
    tasks.push(pickup);
  }
  if (!active) return tasks;

  for (let slot = 1; slot <= goal.count; slot++) {
    const seal = candidate(
      state,
      "duties",
      goal.id,
      String(slot),
      goal.title,
      `Seal ${slot} of ${goal.count}`,
      goal.minutes,
      deadline,
      now,
    );
    if (seal.id in state.completions) continue;
    const target = deadline - 2 * WEEK + ((slot - 1) * 2 * WEEK) / goal.count;
    seal.priority = Math.max(
      31 * MINUTE,
      Math.min(seal.priority, target - now),
    );
    return [...tasks, seal];
  }
  return [
    ...tasks,
    candidate(
      state,
      "duties",
      HAND_IN_JOURNAL,
      "1",
      "Hand in Wondrous Tails",
      location,
      2,
      deadline,
      now,
    ),
  ];
}

function goalTasks(state: PlannerState, module: ModuleId, now: number) {
  const tasks: Candidate[] = [];
  for (const goal of GOALS.filter(
    (goal) => goal.module === module && eligible(state, goal),
  )) {
    if (goal.period === "journal") {
      tasks.push(...journalTasks(state, goal, now));
      continue;
    }
    const deadline =
      goal.id === "jumbo"
        ? jumboCactpotReset(now, state.cactpotRegion)
        : goal.period === "day"
          ? dailyReset(now)
          : weeklyReset(now);
    // Judging opens Friday at 08:00 UTC, three days after weekly reset.
    if (goal.id === "fashion" && now < deadline - 4 * DAY) continue;
    for (let slot = 1; slot <= goal.count; slot++) {
      const detail =
        goal.id === "gates"
          ? `GATE ticket ${slot} of ${goal.count}`
          : goal.period === "day"
            ? "Daily"
            : goal.id === "jumbo"
              ? "Claim any winnings from the last draw and buy tickets for the next one"
              : "Weekly challenge";
      const task = candidate(
        state,
        module,
        goal.id,
        String(slot),
        goal.title,
        detail,
        goal.minutes,
        deadline,
        now,
      );
      if (task.id in state.completions) continue;
      if (goal.link) task.link = goal.link;
      tasks.push(task);
      break;
    }
  }
  return tasks;
}

function countPrefix(state: PlannerState, prefix: string) {
  return Object.keys(state.completions).filter((key) => key.startsWith(prefix))
    .length;
}

function deliveryTasks(state: PlannerState, now: number) {
  const deadline = weeklyReset(now);
  const settings = state.modules.deliveries;
  const weeklyLimit = settings.preset === "minimum" ? 6 : 12;
  let left = weeklyLimit - countPrefix(state, `deliveries/${deadline}/`);
  const tasks: Candidate[] = [];
  const available = GOALS.filter(
    (goal) => goal.module === "deliveries" && eligible(state, goal),
  );
  const remaining = (goal: Goal) => {
    const { rank, points } = state.deliveries[goal.id] ?? {
      rank: 1,
      points: 0,
    };
    return rank >= 5
      ? 0
      : Math.ceil((deliveryThreshold(rank) - points) / deliveryGain(rank)) +
          (4 - rank) * 6;
  };
  available.sort((a, b) => remaining(b) - remaining(a));
  for (const goal of available) {
    if (left <= 0) break;
    if (remaining(goal) <= 0 && settings.preset !== "full") continue;
    const used = countPrefix(state, `deliveries/${deadline}/${goal.id}/`);
    const amount = Math.min(
      left,
      6 - used,
      settings.preset === "full" ? 6 : remaining(goal),
    );
    if (amount <= 0) continue;
    let slot = 1;
    while (`deliveries/${deadline}/${goal.id}/${slot}` in state.completions)
      slot++;
    tasks.push(
      candidate(
        state,
        "deliveries",
        goal.id,
        String(slot),
        `Deliver to ${goal.title}`,
        `${amount} planned this week`,
        goal.minutes,
        deadline,
        now,
      ),
    );
    left -= amount;
  }
  return tasks;
}

function gainAt(society: Society, rank: number) {
  return society.gains?.[rank - 1] ?? society.gain;
}

function remainingQuests(
  society: Society,
  rank: number,
  points: number,
  target: number,
) {
  let total = 0;
  for (let tier = rank; tier < target; tier++) {
    total += Math.ceil(
      Math.max(0, rankThreshold(tier) - (tier === rank ? points : 0)) /
        gainAt(society, tier),
    );
  }
  return total;
}

interface Offer {
  task: Candidate;
  slotPrefix: string;
  completed: number;
  available: number;
  remaining: number;
  weight: number;
  skipSlots?: number;
}

function rankUpBonus(society: Society, rank: number) {
  return rank === 6 && !["namazu", "moogle"].includes(society.id) ? 0 : 3;
}

function societyDailyCap(
  state: PlannerState,
  society: Society,
  prefix: string,
) {
  return (
    3 +
    Object.keys(state.completions)
      .filter((id) => id.startsWith(prefix + "rank-"))
      .reduce(
        (cap, id) =>
          cap +
          rankUpBonus(society, Number(id.slice((prefix + "rank-").length))),
        0,
      )
  );
}

function limitSocietyOffers(state: PlannerState, offers: Offer[]) {
  const pointsLeft = new Map<string, number>();
  for (const offer of offers) {
    // ARR givers share the same reputation threshold.
    const society = offer.task.goal;
    const rep = state.societies[society];
    const points =
      pointsLeft.get(society) ?? rankThreshold(rep.rank) - rep.points;
    const gain = offer.task.gain!;
    offer.available = Math.min(offer.available, Math.ceil(points / gain));
    pointsLeft.set(society, Math.max(0, points - offer.available * gain));
  }
}

function chooseSocieties(
  offers: Offer[],
  rankUps: Candidate[],
  visited: Set<string>,
  spent: Map<string, number>,
  latest: Map<string, number>,
  maxSocieties: number,
) {
  if (visited.size > maxSocieties) return new Set<string>();
  const capacity = new Map<string, number>();
  for (const { task, available } of offers) {
    capacity.set(task.goal, (capacity.get(task.goal) ?? 0) + available);
  }
  for (const task of rankUps) capacity.set(task.goal, 3);

  const available = SOCIETIES.filter(({ id }) => capacity.has(id));
  const active = available.filter(({ id }) => visited.has(id));
  const newSocieties = available
    .filter(({ id }) => !visited.has(id))
    .sort(
      (a, b) =>
        (latest.get(a.id) ?? 0) - (latest.get(b.id) ?? 0) ||
        a.expansion - b.expansion,
    );
  const slots = maxSocieties - visited.size;
  const choices = [active];
  if (slots >= 1) {
    for (const [index, society] of newSocieties.entries()) {
      choices.push([...active, society]);
      if (slots >= 2) {
        for (const other of newSocieties.slice(index + 1))
          choices.push([...active, society, other]);
      }
    }
  }

  let best = active;
  let bestCount = -1;
  let fewestExpansions = Infinity;
  for (const choice of choices) {
    const count = choice.reduce(
      (sum, { id }) =>
        sum +
        Math.min(capacity.get(id) ?? 0, Math.max(0, 3 - (spent.get(id) ?? 0))),
      0,
    );
    const expansions = new Set(choice.map(({ expansion }) => expansion)).size;
    if (
      count > bestCount ||
      (count === bestCount && expansions < fewestExpansions)
    ) {
      best = choice;
      bestCount = count;
      fewestExpansions = expansions;
    }
  }
  return new Set(best.map(({ id }) => id));
}

function societyRankUpTask(
  state: PlannerState,
  society: Society,
  rank: number,
  deadline: number,
  now: number,
) {
  const npc = society.rankNpcs?.[rank - 1] ?? society.rankNpc;
  const task = candidate(
    state,
    "societies",
    society.id,
    `rank-${rank}`,
    `Rank up · ${society.name}`,
    [npc, society.location].filter(Boolean).join(" · "),
    8,
    deadline,
    now,
  );
  task.rankUp = true;
  // Surface the promotion before routine tasks within the same urgency group.
  task.priority -= DAY;
  return task;
}

function societyTasks(state: PlannerState, now: number) {
  const deadline = dailyReset(now);
  const settings = state.modules.societies;
  const priority = state.societyPriority ?? "fewer-stops";
  const order = state.societyOrder ?? "oldest";
  const mountsFirst = state.societyMountsFirst ?? true;
  const prefix = `societies/${deadline}/`;
  const saved = state.societyPlan;
  const reserved = new Set(
    saved?.reset === deadline &&
      saved.preset === settings.preset &&
      (saved.priority ?? "fewer-stops") === priority &&
      (saved.mountsFirst ?? false) === mountsFirst &&
      (priority !== "one-by-one" || (saved.order ?? "oldest") === order)
      ? saved.ids
      : [],
  );
  const spent = new Map<string, number>();
  const visited = new Set<string>();
  const undoStops =
    state.societyUndoStops?.reset === deadline
      ? state.societyUndoStops.societies
      : [];
  for (const society of undoStops) visited.add(society);
  const latest = new Map<string, number>();
  let used = 0;
  for (const [id, time] of Object.entries(state.completions)) {
    const [module, , society, slot] = id.split("/");
    if (module !== "societies") continue;
    latest.set(society, Math.max(latest.get(society) ?? 0, time));
    if (!id.startsWith(prefix)) continue;
    visited.add(society);
    if (slot.startsWith("rank-")) continue;
    spent.set(society, (spent.get(society) ?? 0) + 1);
    used++;
  }
  const maxSocieties = settings.preset === "minimum" ? 1 : 2;
  const full = settings.preset === "full";
  let left = Math.max(0, (full ? 12 : 3 * maxSocieties) - used);
  const results: Candidate[] = [];
  const unlockedSocieties = SOCIETIES.filter(
    ({ id, expansion }) =>
      state.societies[id]?.unlocked &&
      expansion <= state.expansion &&
      settings.overrides[id] !== false,
  );
  const mountRank = (society: Society) => society.mountRank ?? society.maxRank;
  const unlockingMounts =
    mountsFirst &&
    unlockedSocieties.some(
      (society) => state.societies[society.id].rank < mountRank(society),
    );
  const targetRank = (society: Society) =>
    unlockingMounts ? mountRank(society) : society.maxRank;
  const eligibleSocieties = unlockedSocieties.filter(
    (society) => state.societies[society.id].rank < targetRank(society),
  );
  const offers: Offer[] = [];
  for (const society of eligibleSocieties) {
    const rep = state.societies[society.id];
    const threshold = rankThreshold(rep.rank);
    if (rep.points >= threshold) {
      const task = societyRankUpTask(state, society, rep.rank, deadline, now);
      if (!(task.id in state.completions)) results.push(task);
      continue;
    }
    const remaining = remainingQuests(
      society,
      rep.rank,
      rep.points,
      targetRank(society),
    );
    const idPrefix = prefix + society.id + "/";
    const add = (
      key: string,
      npc: string,
      gain: number,
      cap: number,
      weight: number,
    ) => {
      const slotPrefix = idPrefix + key + "-";
      const completed = countPrefix(state, slotPrefix);
      const available = Math.min(
        cap - completed,
        Math.ceil((threshold - rep.points) / gain),
      );
      if (available <= 0) return;
      const task = candidate(
        state,
        "societies",
        society.id,
        `${key}-1`,
        `${society.name} daily`,
        `${npc} · ${society.location}`,
        5,
        deadline,
        now,
      );
      task.gain = gain;
      offers.push({
        task,
        slotPrefix,
        completed,
        available,
        remaining,
        weight,
      });
    };
    if (society.expansion === 0) {
      if (society.id === "ixal")
        add("supply", "Ehcatl Nine Manciple", 70, 1, 2);
      // ARR retains three dailies from each unlocked giver.
      for (let tier = rep.rank; tier >= 1; tier--) {
        add(
          `giver${tier}`,
          society.givers?.[tier - 1] ?? society.npc,
          gainAt(society, tier),
          3,
          tier / rep.rank,
        );
      }
    } else {
      add(
        "daily",
        society.npc,
        society.gain,
        societyDailyCap(state, society, idPrefix),
        1,
      );
    }
  }
  // Prefer high-yield givers and longer remaining reputation chains.
  offers.sort(
    (a, b) =>
      b.weight - a.weight ||
      b.remaining - a.remaining ||
      a.task.goal.localeCompare(b.task.goal),
  );
  limitSocietyOffers(state, offers);
  if (full) {
    for (const society of eligibleSocieties) {
      const rep = state.societies[society.id];
      const nextRank = rep.rank + 1;
      const idPrefix = prefix + society.id + "/";
      if (
        nextRank >= targetRank(society) ||
        idPrefix + "rank-" + rep.rank in state.completions
      )
        continue;
      const ready = offers.filter(({ task }) => task.goal === society.id);
      const points = ready.reduce(
        (sum, offer) => sum + offer.available * (offer.task.gain ?? 0),
        rep.points,
      );
      if (points < rankThreshold(rep.rank)) continue;
      const arr = society.expansion === 0;
      const key = arr ? `giver${nextRank}` : "daily";
      const slotPrefix = idPrefix + key + "-";
      const completed = countPrefix(state, slotPrefix);
      const skipSlots = arr ? 0 : (ready[0]?.available ?? 0);
      const gain = gainAt(society, nextRank);
      const cap = arr
        ? 3
        : societyDailyCap(state, society, idPrefix) +
          rankUpBonus(society, rep.rank);
      const available = Math.min(
        cap - completed - skipSlots,
        Math.ceil(rankThreshold(nextRank) / gain),
      );
      if (available <= 0) continue;
      const npc = arr
        ? (society.givers?.[nextRank - 1] ?? society.npc)
        : society.npc;
      const task = candidate(
        state,
        "societies",
        society.id,
        key,
        `${society.name} daily`,
        `${npc} · ${society.location}`,
        5,
        deadline,
        now,
      );
      task.blocked = "Complete the rank-up first";
      task.dependsOn = [`${idPrefix}rank-${rep.rank}`];
      offers.push({
        task,
        slotPrefix,
        completed,
        available,
        skipSlots,
        remaining: remainingQuests(
          society,
          rep.rank,
          rep.points,
          targetRank(society),
        ),
        weight: 1,
      });
    }
  }
  const slotsByOffer = new Map<Offer, string[]>();
  for (const offer of offers) {
    const slots: string[] = [];
    let skip = offer.skipSlots ?? 0;
    for (let slot = 1; slots.length < offer.available; slot++) {
      const id = offer.slotPrefix + slot;
      if (id in state.completions) continue;
      if (skip > 0) skip--;
      else slots.push(id);
    }
    slotsByOffer.set(offer, slots);
    if (slots.some((id) => reserved.has(id))) visited.add(offer.task.goal);
  }
  for (const task of results) {
    if (reserved.has(task.id)) visited.add(task.goal);
  }
  if (full && priority === "fewer-stops") {
    const capacity = new Map<string, number>();
    for (const { task, available } of offers) {
      capacity.set(task.goal, (capacity.get(task.goal) ?? 0) + available);
    }
    // Use already visited societies first, then fill the allowance with
    // the largest batches to minimize additional stops.
    offers.sort(
      (a, b) =>
        Number(undoStops.includes(b.task.goal)) -
          Number(undoStops.includes(a.task.goal)) ||
        Number(visited.has(b.task.goal)) - Number(visited.has(a.task.goal)) ||
        capacity.get(b.task.goal)! - capacity.get(a.task.goal)!,
    );
    const order = [...new Set(offers.map(({ task }) => task.goal))];
    offers.sort(
      (a, b) => order.indexOf(a.task.goal) - order.indexOf(b.task.goal),
    );
  }
  const prioritized = eligibleSocieties.filter(
    ({ id }) =>
      results.some(({ goal }) => goal === id) ||
      offers.some(({ task, available }) => task.goal === id && available > 0),
  );
  if (priority !== "fewer-stops") {
    const distance = new Map(
      prioritized.map((society) => {
        const { rank, points } = state.societies[society.id];
        return [
          society.id,
          remainingQuests(society, rank, points, targetRank(society)),
        ];
      }),
    );
    prioritized.sort((a, b) => {
      if (priority === "simultaneously")
        return (
          distance.get(b.id)! - distance.get(a.id)! ||
          (latest.get(a.id) ?? 0) - (latest.get(b.id) ?? 0)
        );
      return order === "closest"
        ? distance.get(a.id)! - distance.get(b.id)!
        : a.expansion - b.expansion;
    });
    const positions = new Map(prioritized.map(({ id }, index) => [id, index]));
    offers.sort(
      (a, b) =>
        Number(undoStops.includes(b.task.goal)) -
          Number(undoStops.includes(a.task.goal)) ||
        (positions.get(a.task.goal) ?? Infinity) -
          (positions.get(b.task.goal) ?? Infinity),
    );
  }
  let selected: Set<string> | null = null;
  if (!full) {
    if (priority === "fewer-stops") {
      selected = chooseSocieties(
        offers,
        results,
        visited,
        spent,
        latest,
        maxSocieties,
      );
    } else if (visited.size > maxSocieties) {
      selected = new Set();
    } else {
      const remaining = maxSocieties - visited.size;
      const newStops = prioritized
        .filter(({ id }) => !visited.has(id))
        .slice(0, remaining);
      selected = new Set([...visited, ...newStops.map(({ id }) => id)]);
    }
  }
  const tasks = results.filter(({ goal }) => !selected || selected.has(goal));
  const allocated = new Map<Offer, string[]>();
  // Honor existing commitments before assigning any newly unlocked slots.
  const passes =
    full && priority === "simultaneously"
      ? ["reserved", "spread", "fill"]
      : ["reserved", "fill"];
  for (const pass of passes) {
    for (const offer of offers) {
      const society = offer.task.goal;
      if (selected && !selected.has(society)) continue;
      const used = spent.get(society) ?? 0;
      const allowance =
        full && pass !== "spread"
          ? left
          : Math.min(left, Math.max(0, 3 - used));
      if (allowance === 0) continue;
      if (offer.task.blocked) {
        const rep = state.societies[society];
        const points = [...allocated].reduce(
          (sum, [daily, ids]) =>
            sum +
            (daily.task.goal === society && !daily.task.blocked
              ? ids.length * (daily.task.gain ?? 0)
              : 0),
          rep.points,
        );
        if (points < rankThreshold(rep.rank)) continue;
      }
      const ids = slotsByOffer
        .get(offer)!
        .filter((id) =>
          pass === "reserved"
            ? reserved.has(id)
            : !allocated.get(offer)?.includes(id),
        )
        .slice(0, allowance);
      if (!ids.length) continue;
      allocated.set(offer, [...(allocated.get(offer) ?? []), ...ids]);
      spent.set(society, used + ids.length);
      left -= ids.length;
    }
  }
  for (const [offer, ids] of allocated) {
    for (const id of ids) {
      const slot = id.slice(offer.slotPrefix.length);
      tasks.push({
        ...offer.task,
        id,
        detail: `${offer.task.detail} · Quest ${slot} of ${offer.completed + (offer.skipSlots ?? 0) + ids.length}`,
      });
    }
  }
  if (full && priority !== "fewer-stops") {
    const lastPlanned = prioritized.findLastIndex(({ id }) =>
      tasks.some(({ goal, rankUp }) => goal === id && !rankUp),
    );
    const focus = new Set(
      prioritized.slice(0, Math.max(1, lastPlanned + 1)).map(({ id }) => id),
    );
    for (let index = tasks.length - 1; index >= 0; index--) {
      const task = tasks[index];
      if (task.rankUp && !visited.has(task.goal) && !focus.has(task.goal))
        tasks.splice(index, 1);
    }
  }
  for (const society of eligibleSocieties) {
    const { rank, points } = state.societies[society.id];
    if (points >= rankThreshold(rank)) continue;
    const dailies = tasks.filter(
      (task) => task.goal === society.id && !task.blocked,
    );
    const plannedPoints = dailies.reduce(
      (sum, task) => sum + (task.gain ?? 0),
      points,
    );
    if (plannedPoints < rankThreshold(rank)) continue;
    const promotion = societyRankUpTask(state, society, rank, deadline, now);
    if (promotion.id in state.completions) continue;
    promotion.blocked =
      dailies.length === 1
        ? "Complete the daily first"
        : "Complete the dailies first";
    promotion.dependsOn = dailies.map(({ id }) => id);
    tasks.push(promotion);
  }
  return tasks;
}

function timerTasks(state: PlannerState, now: number): Candidate[] {
  const starts = timerStarts(state);
  const tasks: Candidate[] = [];
  for (const [id, timer] of Object.entries(state.activityTimers ?? {})) {
    if (timer.paused) continue;
    const start = starts.get(id);
    const readyAt =
      start === undefined ? now : start + timer.hours * TIMER_HOUR;
    if (readyAt > now) continue;
    const detail = {
      squadron:
        start === undefined
          ? "Dispatch your squadron"
          : "Review the report and dispatch again",
      retainer:
        start === undefined
          ? "Send your retainer on a venture"
          : "Collect the results and send out again",
      map: "Gather a timeworn map",
      custom: "Log the activity to start its timer",
    }[timer.kind];
    tasks.push({
      id: `timers/${start ?? 0}/${id}/1`,
      goal: id,
      module: "timers",
      title: timer.name,
      detail,
      deadline: readyAt,
      minutes: 0,
      status: "normal",
      priority: readyAt - now,
    });
  }
  return tasks;
}

const generators: Record<
  ModuleId,
  (state: PlannerState, now: number) => Candidate[]
> = {
  duties: (state, now) => goalTasks(state, "duties", now),
  saucer: (state, now) => goalTasks(state, "saucer", now),
  deliveries: deliveryTasks,
  societies: societyTasks,
  timers: timerTasks,
};

export function plan(
  state: PlannerState,
  now: number,
  jobs?: Record<string, number>,
): Task[] {
  const tasks = MODULES.filter(({ id }) => state.modules[id]?.enabled).flatMap(
    ({ id }) => generators[id](state, now),
  );
  for (const task of tasks) {
    const hint = jobHint(task, jobs);
    if (hint) task.detail += ` · ${hint}`;
  }
  const order = { late: 0, urgent: 1, normal: 2 };
  return tasks.sort(
    (a, b) =>
      Number(Boolean(a.blocked)) - Number(Boolean(b.blocked)) ||
      order[a.status] - order[b.status] ||
      a.priority - b.priority,
  );
}

export function complete(
  state: PlannerState,
  task: Task,
  now: number,
  jobs?: Record<string, number>,
): PlannerState {
  // Revalidate against the current plan. A stale tab cannot spend allowances
  // twice or credit a goal after reset, a manual correction, or deactivation.
  const currentPlan = plan(state, now, jobs);
  const current = currentPlan.find((item) => item.id === task.id) as
    | Candidate
    | undefined;
  if (!current || current.blocked) return state;
  const next = structuredClone(state);
  next.completions[current.id] = now;
  const { id, module, goal, title, detail } = current;
  if (module === "societies") {
    next.societyPlan = {
      reset: current.deadline,
      preset: state.modules.societies.preset,
      priority: state.societyPriority,
      order: state.societyOrder,
      mountsFirst: state.societyMountsFirst ?? true,
      ids: currentPlan
        .filter((item) => item.module === "societies")
        .map((item) => item.id),
    };
  }
  const entry: CompletionEntry = { id, module, goal, title, detail };
  const progress = progressFor(next, entry);
  if (progress) {
    const before = { rank: progress.rank, points: progress.points };
    const effect = { before, gain: current.gain, rankUp: current.rankUp };
    const after = applyCompletion(module, before, effect);
    Object.assign(progress, after);
    entry.progress = { ...effect, after };
  }
  next.recentCompletions = [...(next.recentCompletions ?? []), entry].slice(-5);
  return next;
}

function progressFor(state: PlannerState, { module, goal }: CompletionEntry) {
  if (module === "societies") return state.societies[goal];
  if (module === "deliveries")
    return (state.deliveries[goal] ??= { rank: 1, points: 0 });
}

function applyCompletion(
  module: ModuleId,
  { rank, points }: Progress,
  effect: { rankUp?: boolean; gain?: number },
): Progress {
  if (module === "societies") {
    if (effect.rankUp) return { rank: rank + 1, points: 0 };
    return {
      rank,
      points: Math.min(rankThreshold(rank), points + (effect.gain ?? 0)),
    };
  }
  if (rank >= 5) return { rank, points };
  points += deliveryGain(rank);
  return points >= deliveryThreshold(rank)
    ? { rank: rank + 1, points: 0 }
    : { rank, points };
}

function sameProgress(a: Progress | undefined, b: Progress): boolean {
  return a?.rank === b.rank && a.points === b.points;
}

export function undoCompletion(
  state: PlannerState,
  id: string,
  now: number,
): PlannerState {
  const next = structuredClone(state);
  const entries = next.recentCompletions ?? [];
  const index = entries.findIndex((entry) => entry.id === id);
  if (index < 0 || !(id in next.completions)) return state;
  const entry = entries[index];
  if (entry.module === "duties") {
    const deadline = Number(id.split("/")[1]);
    if (
      entry.goal === PICK_UP_JOURNAL &&
      countPrefix(state, `duties/${deadline + WEEK}/seals/`)
    )
      throw Error("Undo the seals on this journal before undoing pickup.");
    if (
      entry.goal === "seals" &&
      journalTaskId(deadline, HAND_IN_JOURNAL) in state.completions
    )
      throw Error("Undo the journal hand-in before undoing a seal.");
    if (
      entry.goal === HAND_IN_JOURNAL &&
      Object.entries(state.completions).some(
        ([key, completed]) =>
          key.endsWith(`/${PICK_UP_JOURNAL}/1`) &&
          completed >= state.completions[id] &&
          Number(key.split("/")[1]) > deadline - WEEK &&
          completed < deadline,
      )
    )
      throw Error(
        "Undo pickup of the next journal before undoing this hand-in.",
      );
  }
  if (entry.progress) {
    const progress = progressFor(next, entry);
    const later = entries
      .slice(index + 1)
      .filter(
        ({ module, goal }) => module === entry.module && goal === entry.goal,
      );
    let previous = entry.progress.after;
    let revised = entry.progress.before;
    for (const completion of later) {
      const effect = completion.progress;
      if (!effect || !sameProgress(effect.before, previous))
        throw Error("Progress was edited after this completion.");
      if (
        entry.module === "societies" &&
        (revised.rank !== effect.before.rank ||
          (effect.rankUp && revised.points < rankThreshold(revised.rank)))
      )
        throw Error(
          "Undo the later rank-up or dependent quests for this society first.",
        );
      previous = effect.after;
      effect.before = revised;
      revised = effect.after = applyCompletion(entry.module, revised, effect);
    }
    if (!progress || !sameProgress(progress, previous))
      throw Error("Progress was edited after this completion.");
    Object.assign(progress, revised);
  }
  delete next.completions[id];
  entries.splice(index, 1);
  const reset = dailyReset(now);
  if (entry.module === "societies" && id.startsWith(`societies/${reset}/`)) {
    const stops =
      next.societyUndoStops?.reset === reset
        ? next.societyUndoStops.societies
        : [];
    next.societyUndoStops = {
      reset,
      societies: [...new Set([...stops, entry.goal])],
    };
  }
  return next;
}
