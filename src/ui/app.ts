import {
  complete,
  defaultState,
  deliveryThreshold,
  EXPANSIONS,
  JUMBO_CACTPOT_DRAWS,
  MODULES,
  plan,
  rankThreshold,
  SOCIETIES,
  undoCompletion,
} from "../planner/index.ts";
import { TIMER_TEMPLATES } from "../planner/timers.ts";
import type {
  CactpotRegion,
  ModuleId,
  PlannerState,
  Preset,
  TimerKind,
} from "../planner/types.ts";
import * as api from "../backend/client.ts";
import type { Character } from "../backend/client.ts";
import {
  auth,
  brand,
  character,
  dashboard,
  esc,
  layout,
  moduleList,
  moduleSettings,
} from "./views.ts";

const root = document.querySelector<HTMLElement>("#app")!;
const notice = document.querySelector<HTMLElement>("#notice")!;
const remote = api.configured();
const storageKey = "tataru:device-character:v1";
type RecordState = Character<PlannerState>;
let record: RecordState | null = null;
let stopWatch = () => {};
let saving = false;
let signup = false;
let route = "";
let loadingError = "";
let syncError = false;
let observedAccount: string | null = null;

function localRecord(): RecordState {
  const raw = localStorage.getItem(storageKey);
  return raw
    ? JSON.parse(raw)
    : { id: "device", version: 0, profile: null, state: defaultState() };
}

function tell(message: string) {
  notice.textContent = message;
  if (!message) return;
  const button = document.createElement("button");
  button.textContent = "Dismiss";
  button.type = "button";
  notice.append(button);
}

function routeModule(): ModuleId | undefined {
  return MODULES.find(
    (m) => route === "module/" + m.id && record?.state.modules[m.id]?.enabled,
  )?.id;
}

function render() {
  if (remote && !api.currentUser()) {
    root.innerHTML = auth(signup);
    return;
  }
  if (!record) {
    root.innerHTML = `<main id="main" class="auth">${brand}<div class="panel">${loadingError ? `<p>${esc(loadingError)}</p><button data-retry>Retry</button>${remote ? "<button data-signout>Sign out</button>" : ""}` : "<p>Loading character…</p>"}</div></main>`;
    return;
  }
  const state = record.state;
  const now = Date.now();
  const oldRoute = route;
  route = location.hash.slice(1) || "dashboard";
  const module = routeModule();
  if (!module && !["modules", "character", "dashboard"].includes(route))
    route = "dashboard";
  const content = module
    ? moduleSettings(state, module)
    : route === "modules"
      ? moduleList(state)
      : route === "character"
        ? character(state, record.profile, remote)
        : dashboard(plan(state, now, record.profile?.jobs), state, now);
  const open =
    oldRoute === route
      ? Array.from(root.querySelectorAll("details[open][id]"), (el) => el.id)
      : [];
  const menuOpen =
    oldRoute === route && Boolean(root.querySelector(".rail.open"));
  // Keep an active keyboard control focused when a reset or save redraws the queue.
  const active = document.activeElement as HTMLElement | null;
  const selector =
    oldRoute === route && active && root.contains(active)
      ? Object.entries(active.dataset)
          .map(
            ([key, value]) =>
              `[data-${key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}="${CSS.escape(value || "")}"]`,
          )
          .join("")
      : "";
  root.innerHTML = layout(
    content,
    route,
    state,
    record.profile?.name || (remote ? api.currentUser() || "" : ""),
    remote,
  );
  for (const id of open)
    root.querySelector("details#" + id)?.setAttribute("open", "");
  if (menuOpen) toggleMenu(true);
  if (selector)
    root.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
  document.title =
    (module
      ? MODULES.find((m) => m.id === module)!.name
      : route[0].toUpperCase() + route.slice(1)) + " · Tataru";
}

function toggleMenu(open: boolean) {
  root.querySelector(".rail")?.classList.toggle("open", open);
  root.querySelector("#navtoggle")?.setAttribute("aria-expanded", String(open));
}

async function read() {
  return remote ? api.loadCharacter(defaultState()) : localRecord();
}

async function synchronize() {
  if (saving) return;
  if (remote && api.currentUser() !== observedAccount) {
    await start();
    return;
  }
  const previous = record;
  try {
    const fresh = await read();
    if (saving || record !== previous) return;
    syncError = false;
    if (
      !record ||
      fresh.version !== record.version ||
      fresh.profile?.fetchedAt !== record.profile?.fetchedAt
    ) {
      record = fresh;
      render();
    }
  } catch (error) {
    if (!syncError)
      tell(
        error instanceof Error ? error.message : "Could not sync character.",
      );
    syncError = true;
  }
}

async function start() {
  stopWatch();
  record = null;
  loadingError = "";
  tell("");
  observedAccount = remote ? api.currentUser() : null;
  render();
  if (remote && !observedAccount) return;
  try {
    record = await read();
    if (remote) stopWatch = api.watchCharacter(synchronize);
  } catch (error) {
    loadingError =
      error instanceof Error ? error.message : "Could not load character.";
  }
  render();
}

async function writeLocal(
  before: RecordState,
  next: PlannerState,
): Promise<RecordState> {
  const store = () => {
    if (localRecord().version !== before.version)
      throw Error("Another tab changed this character. Retry your edit.");
    const saved = { ...before, state: next, version: before.version + 1 };
    localStorage.setItem(storageKey, JSON.stringify(saved));
    return saved;
  };
  return navigator.locks ? navigator.locks.request(storageKey, store) : store();
}

async function persist(next: PlannerState) {
  if (!record || saving) return;
  const before = record;
  saving = true;
  root.inert = true;
  try {
    record = remote
      ? await api.saveCharacter(before, next)
      : await writeLocal(before, next);
    tell("");
  } catch (error) {
    try {
      record = await read();
    } catch {
      /* Keep the most recently loaded character visible. */
    }
    tell(error instanceof Error ? error.message : "Could not save changes.");
  } finally {
    saving = false;
    root.inert = false;
    render();
  }
}

root.addEventListener("click", async (e) => {
  const button = (e.target as HTMLElement).closest("button");
  if (!button || saving) return;
  const d = button.dataset;
  if (button.id === "navtoggle") {
    toggleMenu(!root.querySelector(".rail.open"));
    return;
  }
  if ("authmode" in d) {
    signup = !signup;
    render();
    return;
  }
  if ("retry" in d) {
    await start();
    return;
  }
  if ("signout" in d) {
    let message = "";
    try {
      await api.signOut();
    } catch (error) {
      message =
        error instanceof Error ? error.message : "Sign-out request failed.";
    }
    await start();
    if (message) tell(message);
    return;
  }
  if (!record) return;
  if (d.complete) {
    const now = Date.now();
    const task = plan(record.state, now, record.profile?.jobs).find(
      (t) => t.id === d.complete,
    );
    if (!task) {
      render();
      tell("This task is no longer available.");
      return;
    }
    await persist(complete(record.state, task, now, record.profile?.jobs));
    return;
  }
  if (d.undoCompletion) {
    try {
      const next = undoCompletion(record.state, d.undoCompletion, Date.now());
      if (next !== record.state) await persist(next);
    } catch (error) {
      tell(
        error instanceof Error ? error.message : "Could not undo completion.",
      );
    }
    root.querySelector<HTMLElement>("#recent-completions summary")?.focus();
    return;
  }
  const id = routeModule();
  if (
    id === "timers" &&
    d.addTimer &&
    Object.hasOwn(TIMER_TEMPLATES, d.addTimer)
  ) {
    const kind = d.addTimer as TimerKind;
    const next = structuredClone(record.state);
    const timers = (next.activityTimers ??= {});
    const count = Object.values(timers).filter(
      (timer) => timer.kind === kind,
    ).length;
    if (count && (kind === "map" || kind === "squadron")) return;
    const key = Array.from(
      crypto.getRandomValues(new Uint32Array(4)),
      (value) => value.toString(16).padStart(8, "0"),
    ).join("");
    timers[key] = {
      kind,
      hours: 18,
      name: TIMER_TEMPLATES[kind] + (count ? ` ${count + 1}` : ""),
    };
    await persist(next);
    return;
  }
  if (id && id !== "timers" && d.preset) {
    const next = structuredClone(record.state);
    next.modules[id].preset = d.preset as Preset;
    await persist(next);
  }
});

notice.addEventListener("click", (event) => {
  if ((event.target as HTMLElement).closest("button")) tell("");
});

root.addEventListener("change", async (e) => {
  const el = e.target as HTMLInputElement | HTMLSelectElement;
  if (!record || saving || !el.reportValidity()) return;
  const d = el.dataset;
  const next = structuredClone(record.state);
  const id = routeModule();
  const value = el.value;
  const enabled = (el as HTMLInputElement).checked;
  if (
    "expansion" in d &&
    Number(value) >= 0 &&
    Number(value) < EXPANSIONS.length
  )
    next.expansion = Number(value);
  else if (d.module) {
    const module = d.module as ModuleId;
    (next.modules[module] ??= {
      enabled: false,
      preset: "optimized",
      overrides: {},
      minutes: {},
    }).enabled = enabled;
  } else if (!id) return;
  else if (id === "timers") {
    const timer =
      next.activityTimers?.[d.timerName ?? d.timerHours ?? d.timerPause ?? ""];
    if (!timer) return;
    if (d.timerName && value.trim()) timer.name = value.trim();
    else if (d.timerHours) timer.hours = Number(value);
    else if (d.timerPause) timer.paused = enabled;
    else return;
  } else if (id === "saucer" && "cactpotRegion" in d) {
    if (!Object.hasOwn(JUMBO_CACTPOT_DRAWS, value)) return;
    next.cactpotRegion = value as CactpotRegion;
  } else if ("societyPriority" in d) {
    if (
      value !== "fewer-stops" &&
      value !== "one-by-one" &&
      value !== "simultaneously"
    )
      return;
    next.societyPriority = value;
  } else if ("societyOrder" in d) {
    if (value !== "oldest" && value !== "closest") return;
    next.societyOrder = value;
  } else if (id === "societies" && "societyMountsFirst" in d) {
    next.societyMountsFirst = enabled;
  } else if (d.override) {
    if (value) next.modules[id].overrides[d.override] = value === "on";
    else delete next.modules[id].overrides[d.override];
  } else if (d.duration) {
    if (value) next.modules[id].minutes[d.duration] = Number(value);
    else delete next.modules[id].minutes[d.duration];
  } else if (d.unlock) next.unlocks[d.unlock] = enabled;
  else if (d.society || d.srank || d.spoints) {
    const society = SOCIETIES.find(
      (s) => s.id === (d.society || d.srank || d.spoints),
    )!;
    const rep = (next.societies[society.id] ??= {
      unlocked: false,
      rank: society.minRank ?? 1,
      points: 0,
    });
    if (d.society) rep.unlocked = enabled;
    if (d.srank) {
      rep.rank = Number(value);
      rep.points =
        rep.rank === society.maxRank
          ? 0
          : Math.min(rep.points, rankThreshold(rep.rank));
    }
    if (d.spoints) rep.points = Number(value);
  } else if (d.drank || d.dpoints) {
    const progress = (next.deliveries[(d.drank || d.dpoints)!] ??= {
      rank: 1,
      points: 0,
    });
    if (d.drank) {
      progress.rank = Number(value);
      progress.points =
        progress.rank === 5
          ? 0
          : Math.min(progress.points, deliveryThreshold(progress.rank));
    }
    if (d.dpoints) progress.points = Number(value);
  } else return;
  await persist(next);
});

root.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target as HTMLFormElement;
  if (saving || !form.reportValidity()) return;
  const data = new FormData(form);
  saving = true;
  root.inert = true;
  try {
    if (form.id === "auth") {
      await (signup ? api.signUp : api.signIn)(
        String(data.get("username")),
        String(data.get("password")),
      );
      await start();
    } else if (form.id === "lodestone") {
      await api.refreshLodestone(String(data.get("lodestone")));
      record = await read();
      render();
      tell("Lodestone profile updated.");
    }
  } catch (error) {
    tell(error instanceof Error ? error.message : "The request failed.");
  } finally {
    saving = false;
    root.inert = false;
  }
});

document.querySelector(".skip")?.addEventListener("click", (event) => {
  event.preventDefault();
  document.querySelector<HTMLElement>("#main")?.focus();
});
window.addEventListener("hashchange", () => {
  render();
  window.scrollTo(0, 0);
});
window.addEventListener("storage", (e) => {
  if (!remote && e.key === storageKey) void synchronize();
  if (remote && api.currentUser() !== observedAccount) void start();
});
window.setInterval(() => {
  if (!saving && route === "dashboard" && !document.hidden) render();
}, 15000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !saving && route === "dashboard") render();
});
void start();
