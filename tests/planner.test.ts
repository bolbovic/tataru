import { test } from "node:test";
import assert from "node:assert/strict";
import {
  complete,
  dailyReset,
  defaultState,
  plan,
  undoCompletion,
  weeklyReset,
} from "../src/planner/index.ts";
import type { ModuleId, PlannerState } from "../src/planner/types.ts";

const now = Date.parse("2026-07-21T08:00:00Z");
const day = 86400000;

function enabled(module: ModuleId): PlannerState {
  const state = defaultState();
  state.expansion = 5;
  state.modules[module]!.enabled = true;
  return state;
}

test("activity timers run independently from the last check-off and across resets", () => {
  let state = enabled("timers");
  state.activityTimers = {
    squadron: { kind: "squadron", name: "Squadron", hours: 18 },
    alice: { kind: "retainer", name: "Alice", hours: 1 },
    bob: { kind: "retainer", name: "Bob", hours: 18 },
    map: { kind: "map", name: "Timeworn map", hours: 18 },
  };
  const start = now - 30 * 60_000;
  const initial = plan(state, start);
  for (const task of initial) state = complete(state, task, start);
  assert.deepEqual(plan(state, start + 3_600_000 - 1), []);
  assert.deepEqual(
    plan(state, start + 3_600_000).map(({ goal }) => goal),
    ["alice"],
  );
  const ready = plan(state, start + 18 * 3_600_000);
  assert.equal(ready.length, 4);
  assert.ok(ready.every(({ status }) => status === "normal"));
  const squadron = ready.find(({ goal }) => goal === "squadron")!;
  const resent = start + 20 * 3_600_000;
  state = complete(state, squadron, resent);
  assert.ok(
    !plan(state, resent + 18 * 3_600_000 - 1).some(
      ({ goal }) => goal === "squadron",
    ),
  );
  assert.ok(
    plan(state, resent + 18 * 3_600_000).some(
      ({ goal }) => goal === "squadron",
    ),
  );
  assert.ok(
    plan(undoCompletion(state, squadron.id, resent), resent).some(
      ({ id }) => id === squadron.id,
    ),
  );
});

test("older saved characters can load without Timers settings", () => {
  const state = defaultState();
  delete state.modules.timers;
  assert.deepEqual(plan(state, now), []);
});

test("UTC windows roll at the exact reset and previous task IDs cannot credit the new window", () => {
  const state = enabled("duties");
  state.unlocks.trials = true;
  const boundary = Date.parse("2026-07-21T15:00:00Z");
  assert.equal(dailyReset(boundary - 1), boundary);
  assert.equal(dailyReset(boundary), boundary + day);
  assert.equal(weeklyReset(now - 1), now);
  assert.equal(weeklyReset(now), now + 7 * day);
  const previous = plan(state, boundary - 1)[0];
  assert.equal(complete(state, previous, boundary), state);
  const finished = complete(state, previous, boundary - 1);
  assert.equal(plan(finished, boundary - 1).length, 0);
  assert.notEqual(plan(finished, boundary)[0].id, previous.id);
});

test("latest feasible start orders daily tasks and separates missed from urgent", () => {
  const state = enabled("duties");
  state.modules.duties.preset = "full";
  state.unlocks = { trials: true, leveling: true, "main-scenario": true };
  const tasks = plan(state, Date.parse("2026-07-21T14:35:00Z"));
  assert.deepEqual(
    tasks.map((t) => [t.goal, t.status]),
    [
      ["main-scenario", "late"],
      ["leveling", "urgent"],
      ["trials", "urgent"],
    ],
  );
});

test("Gold Saucer GATEs are tracked as five individual tickets", () => {
  let state = enabled("saucer");
  state.modules.saucer.preset = "optimized";
  state.unlocks.gates = true;
  const tickets = [];
  for (let slot = 1; slot <= 5; slot++) {
    const ticket = plan(state, now).find((task) => task.goal === "gates");
    assert.ok(ticket);
    assert.equal(ticket.minutes, 10);
    assert.equal(ticket.detail, `GATE ticket ${slot} of 5`);
    tickets.push(ticket.id);
    state = complete(state, ticket, now);
  }
  assert.equal(new Set(tickets).size, 5);
  assert.equal(
    plan(state, now).some((task) => task.goal === "gates"),
    false,
  );
});

test("Jumbo Cactpot stays checked across Tuesday and returns at the Saturday draw", () => {
  let state = enabled("saucer");
  state.unlocks.jumbo = true;
  const draw = Date.parse("2026-07-25T12:00:00Z");
  const beforeTuesday = now - 1;
  const jumbo = (at: number) =>
    plan(state, at).filter((task) => task.goal === "jumbo");

  const [task] = jumbo(beforeTuesday);
  assert.ok(task);
  assert.equal(task.deadline, draw);
  assert.equal(jumbo(beforeTuesday).length, 1);

  state = complete(state, task, beforeTuesday);
  assert.deepEqual(jumbo(now), []);
  assert.deepEqual(jumbo(draw - 1), []);
  assert.equal(complete(state, task, draw), state);

  const [next] = jumbo(draw);
  assert.ok(next);
  assert.notEqual(next.id, task.id);
  assert.equal(next.deadline, draw + 7 * day);
});

test("Jumbo Cactpot uses the selected data center region's draw", () => {
  const state = enabled("saucer");
  state.unlocks.jumbo = true;
  state.cactpotRegion = "northAmerica";
  const draw = Date.parse("2026-07-26T02:00:00Z");
  assert.equal(
    plan(state, draw - 1).find((task) => task.goal === "jumbo")?.deadline,
    draw,
  );
  assert.equal(
    plan(state, draw).find((task) => task.goal === "jumbo")?.deadline,
    draw + 7 * day,
  );
});

test("society quests can be completed out of order without losing earlier slots", () => {
  let state = enabled("societies");
  state.societies.pixie = { unlocked: true, rank: 3, points: 0 };
  const [first, second, third] = plan(state, now);
  state = complete(state, second, now);
  assert.deepEqual(
    plan(state, now).map(({ id }) => id),
    [first.id, third.id],
  );
  state = complete(state, third, now);
  assert.deepEqual(
    plan(state, now).map(({ id }) => id),
    [first.id],
  );
  assert.match(plan(state, now)[0].detail, /Quest 1 of 3/);
  state = complete(state, first, now);
  assert.deepEqual(plan(state, now), []);
  assert.equal(state.societies.pixie.points, 180);
  assert.equal(complete(state, second, now), state);
});

test("undoing an earlier daily keeps other completions and restores its quest", () => {
  let state = enabled("societies");
  state.societies.kojin = { unlocked: true, rank: 3, points: 0 };
  const [first, second] = plan(state, now);
  state = complete(state, first, now);
  state = complete(state, second, now);
  state = undoCompletion(state, first.id, now);
  assert.equal(state.societies.kojin.points, 60);
  assert.ok(second.id in state.completions);
  assert.ok(plan(state, now).some(({ id }) => id === first.id));
  state = undoCompletion(state, second.id, now);
  assert.equal(state.societies.kojin.points, 0);
});

test("undoing a Kojin daily keeps the Kojin stop when Full replans", () => {
  let state = enabled("societies");
  state.modules.societies.preset = "full";
  state.societies.kojin = { unlocked: true, rank: 4, points: 0 };
  const prefix = `societies/${dailyReset(now)}/`;
  state.completions[prefix + "kojin/rank-3"] = now;
  state.completions[prefix + "sylph/rank-2"] = now;
  for (let i = 1; i <= 11; i++)
    state.completions[prefix + "pixie/daily-" + i] = now;
  const [daily] = plan(state, now);
  assert.equal(daily.goal, "kojin");
  state = complete(state, daily, now);
  state.societies.sylph = { unlocked: true, rank: 3, points: 0 };
  state = undoCompletion(state, daily.id, now);
  assert.deepEqual(
    plan(state, now).map(({ id }) => id),
    [daily.id],
  );
});

test("undo protects later promotions that depend on the reputation gain", () => {
  let state = enabled("societies");
  state.societies.pixie = { unlocked: true, rank: 3, points: 450 };
  const [daily] = plan(state, now);
  state = complete(state, daily, now);
  const [promotion] = plan(state, now);
  state = complete(state, promotion, now);
  assert.throws(() => undoCompletion(state, daily.id, now), /later rank-up/);
  state = undoCompletion(state, promotion.id, now);
  assert.equal(state.societies.pixie.rank, 3);
  assert.equal(state.societies.pixie.points, 510);
  state = undoCompletion(state, daily.id, now);
  assert.equal(state.societies.pixie.points, 450);
});

test("society rank-ups cost no allowance, grant the bonus set, and stale completion is idempotent", () => {
  let state = enabled("societies");
  state.societies.pixie = { unlocked: true, rank: 3, points: 450 };
  const first = plan(state, now)[0];
  state = complete(state, first, now);
  assert.equal(complete(state, first, now), state);
  assert.equal(state.societies.pixie.points, 510);
  const rankUp = plan(state, now)[0];
  assert.match(rankUp.title, /Rank up/);
  assert.deepEqual(
    plan(state, now).map(({ id }) => id),
    [rankUp.id],
  );
  state = complete(state, rankUp, now);
  assert.equal(state.societies.pixie.rank, 4);
  for (let n = 0; n < 2; n++) state = complete(state, plan(state, now)[0], now);
  assert.equal(state.societies.pixie.points, 120);
  assert.deepEqual(plan(state, now), []);
  assert.equal(plan(state, now + day).length, 3);
});

test("Full reserves a single Vanu Vanu stop across a rank-up", () => {
  const initial = enabled("societies");
  initial.modules.societies.preset = "full";
  initial.societies = {
    "vanu-vanu": { unlocked: true, rank: 3, points: 450 },
    kojin: { unlocked: true, rank: 3, points: 0 },
    ananta: { unlocked: true, rank: 3, points: 420 },
  };
  const prefix = `societies/${dailyReset(now)}/`;
  initial.completions[prefix + "vanu-vanu/rank-2"] = now;
  for (let slot = 1; slot <= 6; slot++) {
    const society = slot <= 3 ? "pixie" : "qitari";
    initial.completions[prefix + society + "/daily-" + (((slot - 1) % 3) + 1)] =
      now;
  }
  const before = plan(initial, now);
  assert.equal(before.length, 7);
  assert.ok(before.every(({ goal }) => goal === "vanu-vanu"));
  const ready = before.filter(({ blocked }) => !blocked);
  const preview = before.find(({ title }) => title.startsWith("Rank up"))!;
  const waiting = before.filter(({ dependsOn }) =>
    dependsOn?.includes(preview.id),
  );
  assert.equal(ready.length, 2);
  assert.equal(waiting.length, 4);
  assert.deepEqual(
    preview.dependsOn,
    ready.map(({ id }) => id),
  );
  assert.equal(complete(initial, preview, now), initial);
  assert.equal(complete(initial, waiting[0], now), initial);
  let state = complete(initial, ready[0], now);
  state = complete(state, ready[1], now);
  const promotion = plan(state, now).find(({ blocked }) => !blocked)!;
  assert.match(promotion.title, /Rank up/);
  assert.equal(promotion.id, preview.id);
  assert.equal(plan(state, now).filter(({ blocked }) => blocked).length, 4);
  state = complete(state, promotion, now);
  assert.equal(state.societies["vanu-vanu"].rank, 4);
  assert.deepEqual(
    plan(state, now).map(({ id, blocked }) => [id, blocked]),
    waiting.map(({ id }) => [id, undefined]),
  );
});

test("Moogle shows one daily, its locked promotion and five dependent dailies", () => {
  const state = enabled("societies");
  state.modules.societies.preset = "full";
  state.societies.moogle = { unlocked: true, rank: 4, points: 670 };
  const [daily, preview, ...waiting] = plan(state, now);
  assert.deepEqual(preview.dependsOn, [daily.id]);
  assert.equal(waiting.length, 5);
  assert.ok(
    waiting.every(
      ({ dependsOn, blocked }) =>
        blocked && dependsOn?.length === 1 && dependsOn[0] === preview.id,
    ),
  );
});

test("a rank threshold puts the promotion ahead of other society dailies", () => {
  let state = enabled("societies");
  state.modules.societies.preset = "full";
  state.modules.societies.minutes.pixie = 1;
  state.societies.pixie = { unlocked: true, rank: 3, points: 450 };
  state.societies.qitari = { unlocked: true, rank: 3, points: 0 };

  const daily = plan(state, now).find(({ goal }) => goal === "pixie");
  assert.ok(daily);
  state = complete(state, daily, now);
  const tasks = plan(state, now);
  const promotion = tasks[0];
  assert.equal(promotion.goal, "pixie");
  assert.match(promotion.title, /Rank up/);
  assert.equal(
    tasks.filter(({ goal, blocked }) => goal === "pixie" && !blocked).length,
    1,
  );
  assert.ok(tasks.some(({ goal }) => goal === "qitari"));

  state = complete(state, promotion, now);
  const pixieDailies = plan(state, now).filter(({ goal }) => goal === "pixie");
  assert.equal(pixieDailies.length, 5);
  assert.ok(pixieDailies.every(({ title }) => title === "Pixie daily"));
});

test("manual correction removes a society without refunding today’s spent allowances", () => {
  let state = enabled("societies");
  state.expansion = 3;
  for (const id of [
    "pixie",
    "qitari",
    "dwarf",
    "kojin",
    "ananta",
    "vath",
    "pelupelu",
  ]) {
    state.societies[id] = { unlocked: true, rank: 3, points: 0 };
  }
  assert.ok(plan(state, now).every((t) => t.goal !== "pelupelu"));
  const first = plan(state, now)[0];
  state = complete(state, first, now);
  state.societies[first.goal].rank = 8;
  let count = 1;
  while (plan(state, now).length && count < 14) {
    const next = plan(state, now)[0];
    assert.notEqual(next.goal, first.goal);
    state = complete(state, next, now);
    count++;
  }
  assert.equal(count, 4);
  assert.equal(plan(state, now).length, 0);
  assert.ok(plan(state, now + day).length > 0);
});

test("optimized society tasks plan three each at two societies in one expansion", () => {
  const state = enabled("societies");
  state.expansion = 4;
  for (const id of ["pixie", "qitari", "dwarf", "loporrit", "omicron"]) {
    state.societies[id] = { unlocked: true, rank: 3, points: 0 };
  }
  const tasks = plan(state, now);
  assert.equal(tasks.length, 6);
  const counts = Object.groupBy(tasks, (task) => task.goal);
  assert.deepEqual(
    Object.values(counts).map((group) => group.length),
    [3, 3],
  );
  const expansions = new Set(
    tasks.map((task) =>
      ["pixie", "qitari", "dwarf"].includes(task.goal) ? 3 : 4,
    ),
  );
  assert.equal(expansions.size, 1);
});

test("ARR plans spend high-yield giver slots first, then use lower unlocked givers", () => {
  let state = enabled("societies");
  state.modules.societies.preset = "full";
  state.societies.amaljaa = { unlocked: true, rank: 2, points: 0 };
  for (let i = 0; i < 3; i++) {
    const task = plan(state, now)[0];
    assert.match(task.detail, /Narujj Boh/);
    state = complete(state, task, now);
  }
  assert.equal(state.societies.amaljaa.points, 42);
  assert.match(plan(state, now)[0].detail, /Fibubb Gah/);
});

test("minimum stays with one society, including rank-ups, and rotates at reset", () => {
  let state = enabled("societies");
  state.modules.societies.preset = "minimum";
  state.societies.amaljaa = { unlocked: true, rank: 2, points: 0 };
  state.societies.pixie = { unlocked: true, rank: 3, points: 510 };
  state.societies.qitari = { unlocked: true, rank: 3, points: 510 };
  for (let remaining = 3; remaining > 0; remaining--) {
    const tasks = plan(state, now);
    assert.equal(tasks.length, remaining);
    assert.ok(tasks.every((task) => task.goal === "amaljaa"));
    state = complete(state, tasks[0], now);
  }
  assert.deepEqual(plan(state, now), []);
  const tomorrow = plan(state, now + day);
  assert.equal(tomorrow.length, 1);
  assert.notEqual(tomorrow[0].goal, "amaljaa");
  assert.match(tomorrow[0].title, /Rank up/);
});

test("full schedules twelve eligible society quests without a two-society limit", () => {
  const state = enabled("societies");
  state.modules.societies.preset = "full";
  for (const id of ["pixie", "qitari", "dwarf", "loporrit"]) {
    state.societies[id] = { unlocked: true, rank: 3, points: 0 };
  }
  const tasks = plan(state, now);
  assert.equal(tasks.length, 12);
  assert.equal(new Set(tasks.map((task) => task.goal)).size, 4);
});

test("mounts first pauses Sworn Vath until the last mount unlocks and restores the phase on undo", () => {
  let state = enabled("societies");
  state.modules.societies.preset = "full";
  state.expansion = 1;
  state.societies = {
    vath: { unlocked: true, rank: 7, points: 0 },
    moogle: { unlocked: true, rank: 6, points: 1270 },
    "vanu-vanu": { unlocked: false, rank: 1, points: 0 },
    sylph: { unlocked: true, rank: 1, points: 0 },
    pixie: { unlocked: true, rank: 3, points: 0 },
  };
  state.modules.societies.overrides.sylph = false;

  const [daily, promotion] = plan(state, now);
  assert.deepEqual(
    plan(state, now).map(({ goal }) => goal),
    ["moogle", "moogle"],
  );
  assert.deepEqual(promotion.dependsOn, [daily.id]);
  state = complete(state, daily, now);
  assert.deepEqual(
    plan(state, now).map(({ id }) => id),
    [promotion.id],
  );

  state = complete(state, promotion, now);
  assert.equal(state.societies.moogle.rank, 7);
  assert.deepEqual(
    new Set(plan(state, now).map(({ goal }) => goal)),
    new Set(["moogle", "vath"]),
  );

  state = undoCompletion(state, promotion.id, now);
  assert.deepEqual(
    plan(state, now).map(({ id }) => id),
    [promotion.id],
  );
});

test("mounts first targets the higher unlock when a society has multiple mounts", () => {
  const state = enabled("societies");
  state.modules.societies.preset = "full";
  state.societies = {
    vath: { unlocked: true, rank: 7, points: 0 },
    ananta: { unlocked: true, rank: 7, points: 0 },
  };
  assert.deepEqual(
    plan(state, now).map(({ goal }) => goal),
    Array(3).fill("ananta"),
  );

  state.societyMountsFirst = false;
  assert.equal(
    plan(state, now).filter(({ goal }) => goal === "vath").length,
    3,
  );
});

test("closest first measures distance to the mount rank while unlocking mounts", () => {
  const state = enabled("societies");
  state.modules.societies.preset = "minimum";
  state.societyPriority = "one-by-one";
  state.societyOrder = "closest";
  state.societies = {
    pelupelu: { unlocked: true, rank: 4, points: 0 },
    kojin: { unlocked: true, rank: 7, points: 900 },
  };
  assert.equal(plan(state, now)[0]?.goal, "pelupelu");

  state.societyMountsFirst = false;
  assert.equal(plan(state, now)[0]?.goal, "kojin");
});

test("one by one fills the oldest society before spending Full's remaining allowances", () => {
  const state = enabled("societies");
  state.societyPriority = "one-by-one";
  state.societies.sylph = { unlocked: true, rank: 3, points: 0 };
  state.societies.pixie = { unlocked: true, rank: 3, points: 0 };
  state.modules.societies.preset = "full";
  const tasks = plan(state, now);
  assert.deepEqual(
    tasks.map(({ goal }) => goal),
    [...Array(9).fill("sylph"), ...Array(3).fill("pixie")],
  );
  const afterOne = complete(state, tasks[0], now);
  assert.deepEqual(
    plan(afterOne, now).map(({ id }) => id),
    tasks.slice(1).map(({ id }) => id),
  );

  state.modules.societies.preset = "minimum";
  assert.deepEqual(
    plan(state, now).map(({ goal }) => goal),
    Array(3).fill("sylph"),
  );
  state.modules.societies.preset = "optimized";
  assert.deepEqual(
    plan(state, now).map(({ goal }) => goal),
    [...Array(3).fill("sylph"), ...Array(3).fill("pixie")],
  );
});

test("closest first can focus a later expansion society near max rank", () => {
  const state = enabled("societies");
  state.societyPriority = "one-by-one";
  state.societyOrder = "closest";
  state.modules.societies.preset = "minimum";
  state.societies.sylph = { unlocked: true, rank: 1, points: 0 };
  state.societies.kojin = { unlocked: true, rank: 7, points: 1650 };
  const tasks = plan(state, now);
  assert.equal(tasks.filter(({ blocked }) => !blocked).length, 2);
  assert.ok(tasks.every(({ goal }) => goal === "kojin"));
  assert.match(tasks.at(-1)!.title, /Rank up/);
});

test("simultaneously favors distant societies and fills Full even with only one eligible society", () => {
  const state = enabled("societies");
  state.societyPriority = "simultaneously";
  state.modules.societies.preset = "full";
  state.societies = {
    sylph: { unlocked: true, rank: 3, points: 0 },
    moogle: { unlocked: true, rank: 1, points: 0 },
    pixie: { unlocked: true, rank: 3, points: 0 },
    vath: { unlocked: true, rank: 3, points: 0 },
    kojin: { unlocked: true, rank: 7, points: 1650 },
  };
  assert.deepEqual(
    plan(state, now)
      .filter(({ title }) => !title.startsWith("Rank up"))
      .map(({ goal }) => goal),
    [
      ...Array(3).fill("moogle"),
      ...Array(3).fill("pixie"),
      ...Array(3).fill("vath"),
      ...Array(3).fill("sylph"),
    ],
  );

  state.societies = { sylph: state.societies.sylph };
  assert.equal(plan(state, now).length, 9);
});

test("Full accounts for rank-up batches when minimizing stops", () => {
  const state = enabled("societies");
  state.modules.societies.preset = "full";
  state.societies = {
    sylph: { unlocked: true, rank: 1, points: 30 },
    kobold: { unlocked: true, rank: 1, points: 0 },
    "vanu-vanu": { unlocked: true, rank: 3, points: 450 },
    vath: { unlocked: true, rank: 5, points: 350 },
    moogle: { unlocked: true, rank: 4, points: 550 },
    kojin: { unlocked: true, rank: 3, points: 0 },
    ananta: { unlocked: true, rank: 3, points: 420 },
  };
  const tasks = plan(state, now);
  assert.equal(
    tasks.filter(({ title }) => !title.startsWith("Rank up")).length,
    12,
  );
  assert.equal(new Set(tasks.map((task) => task.goal)).size, 2);
  assert.ok(tasks.some(({ blocked }) => blocked));
});

test("delivery planning respects six per recipient and twelve shared, including edited clients", () => {
  let state = enabled("deliveries");
  state.unlocks = { zhloe: true, kurenai: true, adkiragh: true };
  for (let i = 0; i < 6; i++) {
    const task =
      plan(state, now).find((t) => t.goal === "zhloe") ?? plan(state, now)[0];
    state = complete(state, task, now);
  }
  state.deliveries.zhloe = { rank: 5, points: 0 };
  for (let i = 6; i < 12; i++)
    state = complete(state, plan(state, now)[0], now);
  assert.equal(plan(state, now).length, 0);
  const counts = Object.keys(state.completions).reduce<Record<string, number>>(
    (all, key) => {
      const goal = key.split("/")[2];
      all[goal] = (all[goal] ?? 0) + 1;
      return all;
    },
    {},
  );
  assert.ok(Object.values(counts).every((count) => count <= 6));
  assert.ok(plan(state, now + 7 * day).length > 0);
});

test("weekly Wondrous Tails pickup starts a journal that lasts through the following week", () => {
  let state = enabled("duties");
  state.unlocks = { seals: true };
  const latePickup = now + 6 * day;
  const [pickup] = plan(state, latePickup);
  assert.equal(pickup.goal, "journal-pickup");
  assert.equal(pickup.deadline, now + 7 * day);
  state = complete(state, pickup, latePickup);
  const deadline = now + 14 * day;
  const [first] = plan(state, latePickup);
  assert.equal(first.goal, "seals");
  assert.equal(first.deadline, deadline);
  for (let i = 1; i <= 9; i++) {
    const when = i <= 4 ? latePickup : now + 7 * day;
    const [seal] = plan(state, when).filter((t) => t.goal === "seals");
    assert.equal(seal.detail, `Seal ${i} of 9`);
    state = complete(state, seal, when);
  }
  const nextWeek = now + 7 * day;
  const tasks = plan(state, nextWeek);
  const nextPickup = tasks.find((t) => t.goal === "journal-pickup")!;
  const handIn = tasks.find((t) => t.goal === "journal-hand-in")!;
  assert.ok(nextPickup.blocked);
  assert.equal(handIn.deadline, deadline);
  assert.equal(complete(state, nextPickup, nextWeek), state);
  assert.deepEqual(
    plan(state, deadline).map(({ goal }) => goal),
    ["journal-pickup"],
  );
  state = complete(state, handIn, nextWeek);
  const [availablePickup] = plan(state, nextWeek);
  assert.equal(availablePickup.id, nextPickup.id);
  assert.equal(availablePickup.blocked, undefined);
  state = complete(state, availablePickup, nextWeek);
  assert.throws(
    () => undoCompletion(state, handIn.id, nextWeek),
    /next journal/,
  );
  const [nextSeal] = plan(state, nextWeek);
  assert.equal(nextSeal.detail, "Seal 1 of 9");
  assert.equal(nextSeal.deadline, deadline + 7 * day);
});

test("Wondrous Tails keeps an existing manual journal's seal progress until it expires", () => {
  let state = enabled("duties");
  state.unlocks = { seals: true };
  state.journalDeadline = now + 3 * day;
  state.completions[`duties/${state.journalDeadline}/seals/1`] = now;
  assert.equal(
    plan(state, now).find(({ goal }) => goal === "seals")?.detail,
    "Seal 2 of 9",
  );
  assert.deepEqual(
    plan(state, state.journalDeadline).map(({ goal }) => goal),
    ["journal-pickup"],
  );
  const [pickup] = plan(state, state.journalDeadline);
  state = complete(state, pickup, state.journalDeadline);
  const [seal] = plan(state, now + 3 * day);
  state = complete(state, seal, now + 3 * day);
  assert.throws(
    () => undoCompletion(state, pickup.id, now + 3 * day),
    /Undo the seals/,
  );
});

test("Fashion Report judging and preset overrides preserve unlocks and existing completion", () => {
  let state = enabled("saucer");
  state.modules.saucer.preset = "minimum";
  state.unlocks = { fashion: true, gates: true };
  assert.deepEqual(plan(state, now + 3 * day - 1), []);
  const friday = now + 3 * day;
  state = complete(state, plan(state, friday)[0], friday);
  state.modules.saucer.overrides.gates = true;
  state.modules.saucer.overrides.verminion = true;
  assert.deepEqual(
    plan(state, friday).map((t) => t.goal),
    ["gates"],
  );
});
