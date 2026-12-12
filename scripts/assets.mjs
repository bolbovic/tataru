import { cp, mkdir, readFile, writeFile } from "node:fs/promises";

try {
  process.loadEnvFile(".env");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

const projectUrl = process.env.SUPABASE_URL || "";
const publicKey = process.env.SUPABASE_PUBLISHABLE_KEY || "";
if (Boolean(projectUrl) !== Boolean(publicKey)) {
  throw Error("Set both Supabase configuration values or leave both empty.");
}
if (projectUrl) {
  const url = new URL(projectUrl);
  if (
    url.protocol !== "https:" &&
    !["localhost", "127.0.0.1"].includes(url.hostname)
  )
    throw Error("The Supabase project URL must use HTTPS.");
  if (!publicKey.startsWith("sb_publishable_")) {
    const claims = JSON.parse(
      Buffer.from(publicKey.split(".")[1] || "", "base64url"),
    );
    if (claims.role !== "anon") throw Error("Use a publishable or anon key.");
  }
}
const escape = (value) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;");
let html = await readFile("index.html", "utf8");
html = html.replace(/<meta\s+name=["']supabase-(url|key)["'][^>]*>/gi, "");
html = html.replace(
  "</head>",
  `<meta name="supabase-url" content="${escape(projectUrl)}"><meta name="supabase-key" content="${escape(publicKey)}"></head>`,
);
await mkdir("dist/ui", { recursive: true });
await writeFile("dist/index.html", html);
await cp("src/ui/style.css", "dist/ui/style.css");
