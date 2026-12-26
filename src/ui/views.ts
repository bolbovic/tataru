import {
  DEFAULT_CACTPOT_REGION,
  EXPANSIONS,
  GOALS,
  JUMBO_CACTPOT_DRAWS,
  MODULES,
  SOCIETIES,
  deliveryThreshold,
  dailyReset,
  rankThreshold,
} from "../planner/index.ts";
import type {
  ModuleId,
  PlannerState,
  Preset,
  SocietyPriority,
  Task,
} from "../planner/types.ts";
import { TIMER_HOUR, TIMER_TEMPLATES, timerStarts } from "../planner/timers.ts";
import type { Profile } from "../backend/client.ts";

export function esc(value: unknown): string {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        ch
      ]!,
  );
}

export const symbols: Record<ModuleId, string> = {
  societies: "❧",
  saucer: "✦",
  duties: "⚔",
  deliveries: "◇",
  timers: "◷",
};
const labels: Record<Preset, string> = {
  minimum: "Minimum",
  optimized: "Optimized",
  full: "Full",
};
const focusNotes: Record<
  Exclude<ModuleId, "timers">,
  Record<Preset, string>
> = {
  duties: {
    minimum: "Short roulettes and your next journal seal.",
    optimized: "A wider roulette rotation alongside Wondrous Tails.",
    full: "Every unlocked roulette and your current journal.",
  },
  saucer: {
    minimum: "Mini Cactpot, Fashion Report and quick mini-games.",
    optimized: "Adds Jumbo Cactpot, short race goals, Triple Triad and GATEs.",
    full: "Includes long race goals, Verminion and the remaining challenges.",
  },
  deliveries: {
    minimum: "Plan up to six deliveries for unfinished recipients.",
    optimized: "Use up to twelve allowances to improve satisfaction.",
    full: "Include max-rank recipients when planning the week.",
  },
  societies: {
    minimum: "Up to three daily quests at one society.",
    optimized: "Up to three daily quests each at two societies.",
    full: "Use all twelve daily allowances when enough quests are available.",
  },
};
const presetOrder: Preset[] = ["minimum", "optimized", "full"];
const moduleName = (id: ModuleId) => MODULES.find((m) => m.id === id)!.name;
const checked = (value: boolean | undefined) => (value ? " checked" : "");
const selected = (value: boolean) => (value ? " selected" : "");
export const brand =
  '<a class="brand" href="#dashboard"><span class="sigil" aria-hidden="true">✧</span><span><strong>Tataru</strong><span class="small">Adventurer’s ledger</span></span></a>';

export function layout(
  content: string,
  page: string,
  state: PlannerState,
  account: string,
  remote: boolean,
) {
  function nav(href: string, icon: string, label: string, theme = "") {
    return `<a class="navlink ${theme}" href="#${href}" ${page === href ? 'aria-current="page"' : ""}><span class="icon" aria-hidden="true">${icon}</span>${esc(label)}</a>`;
  }
  const enabled = MODULES.filter((m) => state.modules[m.id]?.enabled);
  return `<div class="shell"><aside class="rail">${brand}<button id="navtoggle" type="button" aria-controls="navigation" aria-expanded="false">Menu</button>
    <nav id="navigation" aria-label="Main navigation">${nav("dashboard", "◈", "Dashboard")}${nav("modules", "⊞", "Modules")}
    ${enabled.length ? '<span class="navgroup">Active modules</span>' : ""}
    ${enabled.map((m) => nav("module/" + m.id, symbols[m.id], m.name, m.id)).join("")}
    <div class="railfoot">${nav("character", "♙", "Character")}</div></nav></aside>
    <main id="main" class="main" tabindex="-1"><header class="mast"><time>${esc(new Intl.DateTimeFormat(undefined, { weekday: "short", month: "long", day: "numeric" }).format(new Date()))}</time>
    <a href="#character">${esc(account || (remote ? "Character" : "On this device"))}</a></header>${content}</main></div>`;
}

function remaining(ms: number): string {
  const minutes = Math.max(0, Math.ceil(ms / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

export function dashboard(
  tasks: Task[],
  state: PlannerState,
  now: number,
): string {
  const late = tasks.filter((t) => !t.blocked && t.status === "late");
  const available = tasks.filter((t) => !t.blocked && t.status !== "late");
  const dependents = new Map<string, Task[]>();
  for (const task of tasks) {
    const prerequisite = task.dependsOn?.at(-1);
    if (!task.blocked || !prerequisite) continue;
    dependents.set(prerequisite, [
      ...(dependents.get(prerequisite) ?? []),
      task,
    ]);
  }
  const nextReset = dailyReset(now);
  const row = (
    t: Task,
  ) => `<div class="task ${t.module} ${t.status}${t.blocked ? " blocked" : ""}"><button type="button" class="checktask" ${t.blocked ? "disabled" : `data-complete="${esc(t.id)}" aria-label="Mark ${esc(t.title)} complete"`}>
    <span class="check" aria-hidden="true"></span><span class="taskbody"><span class="tag">${esc(moduleName(t.module))}</span><strong>${esc(t.title)}</strong>
    ${t.detail ? `<small class="meta">${esc(t.detail)}</small>` : ""}${t.blocked ? `<small class="meta">${esc(t.blocked)}</small>` : ""}</span>
    ${t.module === "timers" ? '<span class="time">Ready</span>' : `<span class="time" title="${esc(new Date(t.deadline).toLocaleString())}">${t.status === "urgent" ? "Urgent · " : ""}${remaining(t.deadline - now)} left<small>~${t.minutes} min</small></span>`}</button>
    ${t.link ? `<a class="helper" href="${esc(t.link)}" target="_blank" rel="noopener noreferrer">Helper</a>` : ""}</div>`;
  function taskChain(task: Task): string {
    return row(task) + (dependents.get(task.id) ?? []).map(taskChain).join("");
  }
  const enabled = MODULES.filter((m) => state.modules[m.id]?.enabled);
  const recent = (state.recentCompletions ?? []).slice().reverse();
  const history = recent.length
    ? `<details class="panel" id="recent-completions"><summary>Recently completed (${recent.length})</summary><ul class="completion-list">${recent.map(({ id, title, detail }) => `<li><div><strong>${esc(title)}</strong>${detail ? `<div class="meta">${esc(detail)}</div>` : ""}</div><button type="button" data-undo-completion="${esc(id)}" aria-label="Undo ${esc(title)}">Undo</button></li>`).join("")}</ul></details>`
    : "";
  return `<div class="heading"><h1>Dashboard</h1></div><div class="stats">
    <div class="stat"><strong>${available.length}</strong><span>Up next</span></div>
    <div class="stat"><strong>${available.filter((t) => t.status === "urgent").length}</strong><span>Urgent</span></div>
    <div class="stat"><strong>${remaining(+nextReset - now)}</strong><span>Daily reset</span></div></div>
    ${history}
    ${late.length ? `<details class="panel" id="late"><summary>Too late to start (${late.length})</summary>${late.map(taskChain).join("")}</details>` : ""}
    <div class="sectionbar"><h2>Task queue</h2><a href="#modules">Manage modules</a></div>
    ${
      available.length
        ? `<div class="tasks">${available.map(taskChain).join("")}</div>`
        : `<div class="panel empty"><h2>${enabled.length ? "No tasks ready" : "Build your task list"}</h2>
    <p class="meta">${enabled.length ? "Check your unlocks and module settings, or return after reset." : "Choose a module to start planning your character’s activities."}</p><a class="button primary" href="#modules">View modules</a></div>`
    }
    ${tasks
      .filter((t) => t.blocked && t.module === "duties")
      .map(
        (t) =>
          `<div class="panel"><strong>${esc(t.title)}</strong><div class="meta">${esc(t.blocked)} · ${remaining(t.deadline - now)} to pick up</div></div>`,
      )
      .join("")}`;
}

export function moduleList(state: PlannerState): string {
  return `<div class="heading"><h1>Modules</h1><p class="meta">Choose what appears on your dashboard. Progress stays saved when a module is off.</p></div>
    ${MODULES.map(
      (
        m,
      ) => `<section class="panel spread ${m.id}"><div class="badge" aria-hidden="true">${symbols[m.id]}</div><div class="grow"><h3>${esc(m.name)}</h3><p class="meta">${esc(m.description)}</p>
      ${state.modules[m.id]?.enabled ? `<a href="#module/${m.id}">Configure</a>` : ""}</div>
      <label class="switch"><input type="checkbox" data-module="${m.id}" aria-label="Enable ${esc(m.name)}"${checked(state.modules[m.id]?.enabled)}></label></section>`,
    ).join("")}`;
}

function advanced(
  state: PlannerState,
  id: Exclude<ModuleId, "timers">,
  goal: string,
  preset: Preset,
  minutes: number,
) {
  const settings = state.modules[id];
  const override = settings.overrides[goal];
  return `<div class="fields"><label class="field">Include<select data-override="${goal}"><option value=""${selected(override === undefined)}>Preset (${presetOrder.indexOf(settings.preset) >= presetOrder.indexOf(preset) ? "on" : "off"})</option><option value="on"${selected(override === true)}>Always</option><option value="off"${selected(override === false)}>Never</option></select></label>
    <label class="field">Minutes<input class="tight" type="number" min="1" max="1440" step="1" data-duration="${goal}" placeholder="${minutes}" value="${esc(settings.minutes[goal])}"></label></div>`;
}

function numberField(
  label: string,
  key: string,
  id: string,
  value: number,
  min: number,
  max: number,
) {
  return `<label class="field">${label}<input class="tight" type="number" required min="${min}" max="${max}" step="1" data-${key}="${id}" value="${value}"></label>`;
}

function timerSettings(state: PlannerState): string {
  const timers = Object.entries(state.activityTimers ?? {});
  const starts = timerStarts(state);
  const now = Date.now();
  const rows = timers
    .map(([id, timer]) => {
      const start = starts.get(id);
      const readyAt =
        start === undefined ? now : start + timer.hours * TIMER_HOUR;
      const status = timer.paused
        ? "Paused"
        : readyAt <= now
          ? "Ready"
          : `Ready ${new Date(readyAt).toLocaleString()}`;
      return `<div class="goal"><div class="fields">
      <label class="field grow">Name<input type="text" required maxlength="60" data-timer-name="${esc(id)}" value="${esc(timer.name)}"></label>
      <label class="field">Interval (hours)<input class="tight" type="number" required min="0.01" max="168" step="any" data-timer-hours="${esc(id)}" value="${esc(timer.hours)}"></label>
      <label class="inline"><input type="checkbox" data-timer-pause="${esc(id)}"${checked(timer.paused)}>Pause</label>
      </div><p class="meta">${esc(status)}</p></div>`;
    })
    .join("");
  const buttons = Object.entries(TIMER_TEMPLATES)
    .filter(
      ([kind]) =>
        (kind !== "squadron" && kind !== "map") ||
        !timers.some(([, timer]) => timer.kind === kind),
    )
    .map(
      ([kind, name]) =>
        `<button type="button" data-add-timer="${kind}">Add ${name.toLowerCase()}</button>`,
    )
    .join("");
  return `<div class="heading"><a href="#modules">Modules</a><h1>Timers</h1></div>
    <section class="panel"><p class="meta">Check off the task after sending a squadron or retainer, or after gathering a map. It returns when the interval elapses.</p>
      <div class="fields">${buttons}</div>${rows}</section>`;
}

export function moduleSettings(state: PlannerState, id: ModuleId): string {
  if (id === "timers") return timerSettings(state);
  const settings = state.modules[id];
  const goals = GOALS.filter(
    (g) => g.module === id && g.expansion <= state.expansion,
  );
  const societies = SOCIETIES.filter((s) => s.expansion <= state.expansion);
  const priority = state.societyPriority ?? "fewer-stops";
  const order = state.societyOrder ?? "oldest";
  const priorities: Record<SocietyPriority, { label: string; detail: string }> =
    {
      "fewer-stops": {
        label: "Fewer stops",
        detail: "Group quests to cut down on travel.",
      },
      "one-by-one": {
        label: "One by one",
        detail:
          "Use as many quests as the workload allows at the first society before moving on.",
      },
      simultaneously: {
        label: "Simultaneously",
        detail:
          "Start with the societies that have the most estimated quests left to their current target. Full spreads the first three quests per society before adding extras.",
      },
    };
  return `<div class="heading"><a href="#modules">Modules</a><h1>${esc(moduleName(id))}</h1></div>
    <section class="panel"><h2>Focus</h2><div class="preset">${presetOrder.map((p) => `<button data-preset="${p}" aria-pressed="${settings.preset === p}">${labels[p]}</button>`).join("")}</div><p class="meta focusnote">${focusNotes[id][settings.preset]}</p></section>
    ${
      id === "saucer"
        ? `<section class="panel"><label class="field">Jumbo Cactpot data center region<select data-cactpot-region>${Object.entries(
            JUMBO_CACTPOT_DRAWS,
          )
            .map(
              ([value, { label }]) =>
                `<option value="${value}"${selected((state.cactpotRegion ?? DEFAULT_CACTPOT_REGION) === value)}>${label}</option>`,
            )
            .join("")}</select></label></section>`
        : ""
    }
    ${
      id === "societies"
        ? `<section class="panel"><label class="field">Society priority<select data-society-priority>${Object.entries(
            priorities,
          )
            .map(
              ([value, { label }]) =>
                `<option value="${value}"${selected(priority === value)}>${label}</option>`,
            )
            .join("")}</select></label>
    <p class="meta focusnote">${priorities[priority].detail}</p>
    ${priority === "one-by-one" ? `<label class="field">Society order<select data-society-order><option value="oldest"${selected(order === "oldest")}>Oldest expansion first</option><option value="closest"${selected(order === "closest")}>Closest to target rank first</option></select></label>` : ""}
    <label class="inline"><input type="checkbox" data-society-mounts-first${checked(state.societyMountsFirst ?? true)}>Unlock mounts first</label>
    <p class="meta focusnote">Reach the mount unlock rank for each included, unlocked society before finishing their reputation.</p>
    </section>`
        : ""
    }
    ${
      id === "societies"
        ? `<section class="panel"><h2>Society reputation</h2><p class="meta">Enable the societies you have unlocked. Enter your current rank and points within that rank.</p>${societies
            .map((s) => {
              const rep = state.societies[s.id] ?? {
                unlocked: false,
                rank: s.minRank ?? 1,
                points: 0,
              };
              return `<div class="goal"><label><input type="checkbox" data-society="${s.id}"${checked(rep.unlocked)}><strong>${esc(s.name)}</strong></label><p class="meta">${esc(s.npc)} · ${esc(s.location)}</p>
      ${rep.unlocked ? `<div class="fields">${numberField("Rank", "srank", s.id, rep.rank, s.minRank ?? 1, s.maxRank)}${numberField("Points", "spoints", s.id, rep.points, 0, rep.rank === s.maxRank ? 0 : rankThreshold(rep.rank))}</div>` : ""}</div>`;
            })
            .join("")}</section>`
        : ""
    }
    ${
      goals.some((g) => g.unlock)
        ? `<section class="panel"><h2>Character unlocks</h2><div class="stack">${goals
            .filter((g) => g.unlock)
            .map(
              (g) =>
                `<label class="inline"><input type="checkbox" data-unlock="${g.id}"${checked(state.unlocks[g.id])}>${esc(g.period === "journal" ? "Wondrous Tails" : g.title)}</label>`,
            )
            .join("")}</div></section>`
        : ""
    }
    ${
      id === "deliveries" && goals.some((g) => state.unlocks[g.id])
        ? `<section class="panel"><h2>Recipient satisfaction</h2>${goals
            .filter((g) => state.unlocks[g.id])
            .map((g) => {
              const row = state.deliveries[g.id] ?? { rank: 1, points: 0 };
              return `<div class="goal"><h3>${esc(g.title)}</h3><div class="fields">${numberField("Rank", "drank", g.id, row.rank, 1, 5)}${numberField("Points", "dpoints", g.id, row.points, 0, row.rank === 5 ? 0 : deliveryThreshold(row.rank))}</div></div>`;
            })
            .join("")}</section>`
        : ""
    }
    <details class="panel" id="advanced"><summary>Advanced settings</summary>
    ${goals.map((g) => `<div class="goal"><h3>${esc(g.title)}</h3>${advanced(state, id, g.id, g.preset, g.minutes)}</div>`).join("")}
    ${id === "societies" ? societies.map((s) => `<div class="goal"><h3>${esc(s.name)}</h3>${advanced(state, id, s.id, "minimum", 5)}</div>`).join("") : ""}</details>
    <p class="meta">Available content follows your <a href="#character">character’s story progress</a>.</p>`;
}

export function character(
  state: PlannerState,
  profile: Profile | null,
  remote: boolean,
): string {
  return `<div class="heading"><h1>Character</h1></div><section class="panel"><h2>Story progress</h2>
    <label class="field">Current expansion<select data-expansion>${EXPANSIONS.map((x, i) => `<option value="${i}"${selected(state.expansion === i)}>${esc(x)}</option>`).join("")}</select></label></section>
    <section class="panel"><h2>Lodestone</h2>
    ${profile ? `<div class="row">${profile.portrait && /^https:\/\//.test(profile.portrait) ? `<img class="portrait" alt="" src="${esc(profile.portrait)}">` : ""}<div><strong>${esc(profile.name)}</strong><p class="meta">${esc(profile.world)}</p><p class="meta">Updated ${esc(new Date(profile.fetchedAt).toLocaleString())}</p></div></div>` : ""}
    ${remote ? `<form id="lodestone" class="fields"><label class="field grow">Character ID or profile URL<input required name="lodestone" value="${esc(profile?.id)}" placeholder="62637652"></label><button>Update from Lodestone</button></form>` : '<p class="meta">Lodestone import and cross-device sync are available with a configured Supabase project.</p>'}
    ${
      profile && Object.keys(profile.jobs).length
        ? `<details class="goal"><summary>Job levels</summary><div class="stack">${Object.entries(
            profile.jobs,
          )
            .map(([name, level]) => `<span>${esc(name)} · ${esc(level)}</span>`)
            .join("")}</div></details>`
        : ""
    }</section>
    ${remote ? "<button data-signout>Sign out</button>" : '<p class="meta">Your ledger is saved in this browser.</p>'}`;
}

export function auth(signup: boolean): string {
  return `<main class="auth" id="main">${brand}<form id="auth" class="panel"><div class="heading"><h2>${signup ? "Create an account" : "Sign in"}</h2></div>
    <label class="field">Username<input name="username" autocomplete="username" required autocapitalize="none" pattern="[a-zA-Z0-9_]{3,32}" title="3–32 letters, digits or underscores"></label>
    <label class="field">Password<input name="password" type="password" autocomplete="${signup ? "new-password" : "current-password"}" ${signup ? 'minlength="8"' : ""} required></label>
    <div class="fields"><button class="primary">${signup ? "Create account" : "Sign in"}</button><button type="button" data-authmode>${signup ? "Back to sign in" : "Create account"}</button></div></form></main>`;
}
