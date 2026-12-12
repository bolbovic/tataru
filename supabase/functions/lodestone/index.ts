import { load } from "npm:cheerio@1.0.0-rc.10";

interface Profile {
  id: string;
  name: string;
  world: string | null;
  portrait: string | null;
  jobs: Record<string, number>;
  fetchedAt: string;
  /** Last observed on Lodestone, per field. The upstream game timestamp is unknown. */
  observedAt?: Record<string, string>;
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info",
};

function json(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: { ...cors, "Cache-Control": "no-store" },
  });
}

async function readPage(url: string) {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    throw new Error("Lodestone could not provide this profile.");
  }
  return load(await response.text());
}

async function fetchProfile(
  id: string,
  previous: Profile | null,
): Promise<Profile> {
  const url = `https://na.finalfantasyxiv.com/lodestone/character/${id}/`;
  const fetchedAt = new Date().toISOString();
  const [page, jobsPage] = await Promise.all([
    readPage(url),
    readPage(url + "class_job/").catch(() => null),
  ]);
  const name = page(".frame__chara__name").first().text().trim();
  if (!name) {
    throw new Error(
      "Character profile is private, unavailable or could not be read.",
    );
  }
  const jobs = { ...previous?.jobs };
  const observedAt: Record<string, string> = {
    ...previous?.observedAt,
    name: fetchedAt,
  };
  jobsPage?.("li").each((_index, element) => {
    const row = jobsPage(element);
    const job = row.find(".character__job__name").text().trim();
    const level = Number(row.find(".character__job__level").text().trim());
    if (
      job && Number.isInteger(level) && level > 0 && level >= (jobs[job] || 0)
    ) {
      jobs[job] = level;
      observedAt["jobs." + job] = fetchedAt;
    }
  });
  const image = page(".frame__chara__face img").first().attr("src") ?? "";
  const world = page(".frame__chara__world").first().text().trim();
  if (world) observedAt.world = fetchedAt;
  if (image.startsWith("https://")) observedAt.portrait = fetchedAt;
  return {
    id,
    name,
    jobs,
    fetchedAt,
    observedAt,
    world: world || previous?.world || null,
    portrait: image.startsWith("https://") ? image : previous?.portrait ?? null,
  };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { headers: cors });
  }
  if (request.method !== "POST") return json({ error: "Use POST." }, 405);
  const authorization = request.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) {
    return json({ error: "Sign in to import a profile." }, 401);
  }
  const base = Deno.env.get("SUPABASE_URL")!;
  const headers = {
    Authorization: authorization,
    apikey: Deno.env.get("SUPABASE_ANON_KEY")!,
    "Content-Type": "application/json",
  };
  try {
    const user = await fetch(base + "/auth/v1/user", { headers });
    if (!user.ok) {
      return json({ error: "Session expired. Sign in again." }, 401);
    }
    const body = await request.json().catch(() => null);
    if (typeof body?.id !== "string" || !/^[1-9]\d{0,11}$/.test(body.id)) {
      return json({ error: "Invalid character ID." }, 400);
    }

    // All database requests use the caller's JWT and the same row policies as the browser.
    const endpoint = base + "/rest/v1/characters";
    const response = await fetch(endpoint + "?select=id,version,profile", {
      headers,
    });
    if (!response.ok) {
      return json({ error: "Could not read character settings." }, 502);
    }
    const [record] = await response.json();
    if (!record) {
      return json(
        { error: "Initialize your character before importing." },
        409,
      );
    }
    if (record.profile?.id && record.profile.id !== body.id) {
      return json({
        error: "This tracker is already linked to another character.",
      }, 409);
    }
    const profile = await fetchProfile(body.id, record.profile);
    const saved = await fetch(
      `${endpoint}?id=eq.${record.id}&version=eq.${record.version}&select=id`,
      {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify({ profile }),
      },
    );
    if (!saved.ok) {
      return json({ error: "Profile could not be saved. Try again." }, 502);
    }
    if (!(await saved.json()).length) {
      return json({
        error: "Character changed during import. Retry the update.",
      }, 409);
    }
    return json(profile);
  } catch {
    return json({
      error:
        "Lodestone import failed. Check profile visibility and try again later.",
    }, 502);
  }
});
