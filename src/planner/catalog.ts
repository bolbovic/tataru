import type { CactpotRegion, Goal, ModuleId, Preset } from "./types.ts";

export const JUMBO_CACTPOT_DRAWS = {
  japan: { label: "Japan", utcDay: 3, utcHour: 12 },
  northAmerica: { label: "North America", utcDay: 4, utcHour: 2 },
  europe: { label: "Europe", utcDay: 3, utcHour: 19 },
  oceania: { label: "Oceania", utcDay: 3, utcHour: 9 },
} satisfies Record<
  CactpotRegion,
  { label: string; utcDay: number; utcHour: number }
>;
export const DEFAULT_CACTPOT_REGION = "japan";

export const EXPANSIONS = [
  "A Realm Reborn",
  "Heavensward",
  "Stormblood",
  "Shadowbringers",
  "Endwalker",
  "Dawntrail",
];
export const MODULES: { id: ModuleId; name: string; description: string }[] = [
  {
    id: "duties",
    name: "Duty Roulettes",
    description: "Daily roulettes and Wondrous Tails seals.",
  },
  {
    id: "societies",
    name: "Society Quests",
    description: "Daily allowances, quest givers and reputation.",
  },
  {
    id: "saucer",
    name: "Gold Saucer",
    description: "Cactpot, Fashion Report and the challenge log.",
  },
  {
    id: "deliveries",
    name: "Custom Deliveries",
    description: "Weekly deliveries and client satisfaction.",
  },
  {
    id: "timers",
    name: "Timers",
    description:
      "Squadron missions, retainer ventures and treasure map cooldowns.",
  },
];

function goal(
  module: ModuleId,
  id: string,
  title: string,
  minutes: number,
  preset: Preset,
  period: Goal["period"],
  extra: Partial<Goal> = {},
): Goal {
  return {
    module,
    id,
    title,
    minutes,
    preset,
    period,
    count: 1,
    expansion: 0,
    unlock: true,
    ...extra,
  };
}

function saucer(
  id: string,
  title: string,
  minutes: number,
  preset: Preset,
  extra: Partial<Goal> = {},
) {
  return goal("saucer", id, title, minutes, preset, "week", extra);
}

function roulette(
  id: string,
  title: string,
  minutes: number,
  preset: Preset,
  expansion = 0,
) {
  return goal("duties", id, title, minutes, preset, "day", { expansion });
}

function delivery(id: string, title: string, expansion: number) {
  return goal("deliveries", id, title, 4, "minimum", "week", {
    expansion,
    count: 6,
  });
}

export const GOALS: Goal[] = [
  roulette("leveling", "Leveling roulette", 25, "optimized"),
  roulette("trials", "Trials roulette", 12, "minimum"),
  roulette("guildhests", "Guildhests roulette", 8, "full"),
  roulette("main-scenario", "Main Scenario roulette", 45, "full"),
  roulette("alliance", "Alliance Raids roulette", 35, "optimized"),
  roulette("normal", "Normal Raids roulette", 15, "minimum", 1),
  roulette("high-level", "High-level Dungeons roulette", 25, "optimized"),
  roulette("frontline", "Frontline roulette", 25, "full"),
  roulette("expert", "Expert roulette", 25, "optimized", 5),
  roulette("level-cap", "Level 100 Dungeons roulette", 25, "full", 5),
  roulette("mentor", "Mentor roulette", 45, "full", 5),
  goal(
    "duties",
    "seals",
    "Fill a Wondrous Tails seal",
    12,
    "minimum",
    "journal",
    { expansion: 1, count: 9 },
  ),
  saucer("mini", "Mini Cactpot tickets", 2, "minimum", {
    period: "day",
    link: "https://ffxiv.pf-n.co/mini-cactpot",
  }),
  saucer(
    "jumbo",
    "Claim Jumbo Cactpot winnings and buy tickets",
    2,
    "optimized",
    {
      link: "https://na.finalfantasyxiv.com/lodestone/playguide/contentsguide/goldsaucer/cactpot/",
    },
  ),
  saucer("fashion", "Fashion Report · score 80", 6, "minimum", {
    link: "https://fashionreportxiv.com/",
  }),
  saucer("minigames", "Play 3 mini-games and earn 100 MGP", 4, "minimum"),
  saucer("gates", "Enter a GATE", 10, "optimized", { count: 5 }),
  saucer("races", "Enter 3 chocobo races and win 1", 15, "optimized"),
  saucer("races-long", "Reach 20 races and 10 wins", 75, "full"),
  saucer("triad", "Win 10 Triple Triad matches", 12, "optimized"),
  saucer("battlehall", "Play 5 Battlehall matches and win 3", 12, "full"),
  saucer("tournament", "Claim an Open Tournament reward", 30, "full"),
  saucer("verminion", "Play 5 Lord of Verminion matches", 35, "full"),
  saucer("mahjong", "Play 2 Doman Mahjong matches", 90, "full"),
  delivery("zhloe", "Zhloe Aliapoh", 1),
  delivery("mnaago", "M’naago", 2),
  delivery("kurenai", "Kurenai", 2),
  delivery("adkiragh", "Adkiragh", 2),
  delivery("kaishirr", "Kai-Shirr", 3),
  delivery("ehlltou", "Ehll Tou", 3),
  delivery("charlemend", "Charlemend", 3),
  delivery("ameliance", "Ameliance", 4),
  delivery("anden", "Anden", 4),
  delivery("margrat", "Margrat", 4),
  delivery("nitowikwe", "Nitowikwe", 5),
  delivery("tiisol", "Tiisol Ja", 5),
];
