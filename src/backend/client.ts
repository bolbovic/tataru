export interface Profile {
  id: string;
  name: string;
  world: string | null;
  portrait: string | null;
  jobs: Record<string, number>;
  fetchedAt: string;
  /** Last observed on Lodestone, per field. The upstream game timestamp is unknown. */
  observedAt?: Record<string, string>;
}

export interface Character<T> {
  id: string;
  state: T;
  version: number;
  profile: Profile | null;
}

interface Session {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  user: { id: string; email: string };
}

const setting = (name: string) =>
  document
    .querySelector<HTMLMetaElement>(`meta[name="${name}"]`)
    ?.content.trim() || "";
const base = setting("supabase-url").replace(/\/$/, "");
const apiKey = setting("supabase-key");
const sessionKey = `tataru:${base}:session`;
const table = "/rest/v1/characters";
const fields = "select=id,state,version,profile";

export function configured() {
  return Boolean(base && apiKey);
}

function stored(): Session | null {
  return JSON.parse(localStorage.getItem(sessionKey) || "null");
}

export function currentUser(): string | null {
  return stored()?.user.email.split("@")[0] || null;
}

class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string,
): Promise<T> {
  if (!configured())
    throw new Error("Configure the Supabase URL and public key first.");
  const response = await fetch(base + path, {
    ...options,
    cache: "no-store",
    headers: {
      apikey: apiKey,
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      response.status,
      data?.error_description ||
        data?.message ||
        data?.msg ||
        data?.error ||
        `Request failed (${response.status}).`,
    );
  }
  return data as T;
}

function storeSession(session: Session) {
  if (!session.refresh_token || !session.user?.email) {
    throw new Error(
      "Username sign-up requires email confirmation to be disabled in Supabase.",
    );
  }
  localStorage.setItem(sessionKey, JSON.stringify(session));
}

async function authenticate(username: string, password: string, path: string) {
  const handle = username.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,32}$/.test(handle)) {
    throw new Error(
      "Use 3–32 letters, numbers or underscores for your username.",
    );
  }
  const session = await request<Session>(path, {
    method: "POST",
    body: JSON.stringify({ email: handle + "@players.invalid", password }),
  });
  storeSession(session);
}

export const signIn = (name: string, password: string) =>
  authenticate(name, password, "/auth/v1/token?grant_type=password");
export const signUp = (name: string, password: string) =>
  authenticate(name, password, "/auth/v1/signup");

let renewing: Promise<Session> | null = null;
async function renew(): Promise<Session> {
  const latest = stored();
  if (!latest) throw new Error("Sign in to continue.");
  if (latest.expires_at * 1000 > Date.now() + 60_000) return latest;
  const next = await request<Session>(
    "/auth/v1/token?grant_type=refresh_token",
    {
      method: "POST",
      body: JSON.stringify({ refresh_token: latest.refresh_token }),
    },
  ).catch((error: unknown) => {
    if (
      error instanceof ApiError &&
      [400, 401].includes(error.status) &&
      stored()?.refresh_token === latest.refresh_token
    )
      localStorage.removeItem(sessionKey);
    throw error;
  });
  if (stored()?.user.id !== latest.user.id)
    throw new Error("Account changed. Reload to continue.");
  storeSession(next);
  return next;
}

async function session(): Promise<Session> {
  const current = stored();
  if (current && current.expires_at * 1000 > Date.now() + 60_000)
    return current;
  if (!renewing) {
    const pending = navigator.locks
      ? navigator.locks.request(sessionKey, renew)
      : renew();
    renewing = Promise.resolve(pending).finally(() => {
      renewing = null;
    });
  }
  return renewing;
}

export async function signOut() {
  const current = stored();
  localStorage.removeItem(sessionKey);
  if (current)
    await request(
      "/auth/v1/logout?scope=local",
      { method: "POST" },
      current.access_token,
    );
}

export async function loadCharacter<T>(defaults: T): Promise<Character<T>> {
  const { access_token } = await session();
  const read = async () =>
    (await request<Character<T>[]>(`${table}?${fields}`, {}, access_token))[0];
  const row = await read();
  if (row) return row;
  try {
    const [created] = await request<Character<T>[]>(
      `${table}?${fields}`,
      {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ state: defaults }),
      },
      access_token,
    );
    return created;
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      const existing = await read();
      if (existing) return existing;
    }
    throw error;
  }
}

export async function saveCharacter<T>(
  record: Character<T>,
  next: T,
): Promise<Character<T>> {
  const { access_token } = await session();
  const [updated] = await request<Character<T>[]>(
    `${table}?id=eq.${encodeURIComponent(record.id)}&version=eq.${record.version}&${fields}`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ state: next }),
    },
    access_token,
  );
  if (!updated)
    throw new Error(
      "Your character changed on another device. Reload and retry this edit.",
    );
  return updated;
}

export async function refreshLodestone(input: string): Promise<Profile> {
  const id = input
    .trim()
    .match(
      /^(?:https:\/\/(?:na|eu|jp|fr|de)\.finalfantasyxiv\.com\/lodestone\/character\/)?([1-9]\d{0,11})\/?$/,
    )?.[1];
  if (!id)
    throw new Error("Enter a Lodestone character ID or public character URL.");
  return request<Profile>(
    "/functions/v1/lodestone",
    {
      method: "POST",
      body: JSON.stringify({ id }),
    },
    (await session()).access_token,
  );
}

export function watchCharacter(
  onChange: () => void | Promise<void>,
): () => void {
  const poll = () => {
    if (document.visibilityState === "visible") void onChange();
  };
  const timer = window.setInterval(poll, 8000);
  document.addEventListener("visibilitychange", poll);
  window.addEventListener("online", poll);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", poll);
    window.removeEventListener("online", poll);
  };
}
