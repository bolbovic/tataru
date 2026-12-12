import type { Task } from "./types.ts";
import { SOCIETIES } from "./societies.ts";
import { GOALS } from "./catalog.ts";

const crafters = new Set([
  "Carpenter",
  "Blacksmith",
  "Armorer",
  "Goldsmith",
  "Leatherworker",
  "Weaver",
  "Alchemist",
  "Culinarian",
]);
const gatherers = new Set(["Miner", "Botanist", "Fisher"]);
const craftSocieties = new Set([
  "ixal",
  "moogle",
  "dwarf",
  "loporrit",
  "yok-huy",
]);
const gatherSocieties = new Set(["qitari", "omicron", "mamool-ja"]);

// A public job level can suggest a qualified job. Only the player knows
// whether a quest chain is unlocked and what rank they currently hold.
export function jobHint(task: Task, jobs?: Record<string, number>): string {
  if (!jobs || !["societies", "deliveries"].includes(task.module)) return "";
  let crafting = true;
  let gathering = true;
  let minimum: number;
  if (task.module === "societies") {
    if (task.id.includes("/rank-")) return "";
    crafting = craftSocieties.has(task.goal) || task.goal === "namazu";
    gathering = gatherSocieties.has(task.goal) || task.goal === "namazu";
    if (!crafting && !gathering) return "";
    const society = SOCIETIES.find((s) => s.id === task.goal);
    if (!society) return "";
    minimum = [1, 50, 60, 70, 80, 90][society.expansion];
  } else {
    const client = GOALS.find(
      (g) => g.module === "deliveries" && g.id === task.goal,
    );
    if (!client) return "";
    minimum = [0, 55, 60, 70, 80, 90][client.expansion];
  }
  const eligible = Object.entries(jobs).filter(
    ([name, level]) =>
      level >= minimum &&
      ((crafting && crafters.has(name)) || (gathering && gatherers.has(name))),
  );
  eligible.sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
  return eligible.length ? eligible[0][0] : "";
}
