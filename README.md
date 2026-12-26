# Tataru

A mobile-first Final Fantasy XIV task dashboard written in TypeScript. Activate modules, set your character’s story progress, then confirm the content you have unlocked. Each module has Minimum, Optimized and Full presets. The dashboard updates when you change a setting, complete a task, or cross a reset.

## Run locally

Install Node.js 24 with npm. From the repository root run:

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:4173. With empty Supabase settings the app keeps a character in browser storage on this device. To rebuild after editing the source, rerun `npm run build`. To serve the current build, run `npm start`. For access from a phone on your LAN, use `HOST=0.0.0.0 npm start` and open the computer’s LAN address on port 4173.

## Run with Docker Compose

Docker Engine with Compose is required. The Compose project has two top-level services. On native Linux, the Supabase CLI service starts the configured local Supabase stack through the host Docker socket using host networking. The web service builds and serves Tataru separately. The local Supabase data volumes survive container restarts.

1. Copy `.env.example` to `.env`.
2. On native Linux, start the Supabase service first with `docker compose up -d --build supabase`. Host networking lets the CLI reach its own database health check at `127.0.0.1`. Docker Desktop does not support this host-network setup. For Docker Desktop, run the Supabase CLI on the host with `supabase start` and leave the Compose `supabase` service stopped.
3. Read its startup output with `docker compose logs -f supabase`. Copy the local **publishable** key printed by Supabase into `.env` as `SUPABASE_PUBLISHABLE_KEY=sb_publishable_...`. Keep the default `SUPABASE_URL` for this computer. For access from another device, set it to `http://<docker-host-LAN-IP>:54321`.
4. Build and start the web service with `docker compose up -d --build web`. Open http://127.0.0.1:4173 on the host, or port 4173 on the LAN when using the LAN URL above. The Supabase CLI publishes its stack ports directly on the Docker host. To expose those ports to other devices, configure `supabase/config.toml` API, DB, Studio and Inbucket ports to bind to the host's LAN interface, then rebuild the web service with the LAN Supabase URL.

Run `docker compose logs -f` to view service logs, `docker compose down` to stop the web service, and `docker compose up -d --build web` after changing app source. Stop the local Supabase stack with `docker compose exec supabase supabase stop`. Supabase accounts and local schema migrations are initialized by the Supabase CLI configuration in `supabase/`.

## Accounts, sync and Lodestone

1. Set up a dedicated Supabase project. Enable email/password sign-in and signup, turn off email confirmation, and set an eight-character minimum password. Tataru maps each username to an internal email alias. These aliases do not receive password reset messages.
2. Install the Supabase CLI, authenticate, and apply the schema and Edge Function from the repository root:

   ```sh
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   supabase db push
   supabase functions deploy lodestone
   ```

3. Copy `.env.example` to `.env` and fill in the project URL and **publishable** key from Supabase. These two values are embedded in the static build. Keep service-role keys and secret keys out of this file.
4. Run `npm run build`. Serve `dist/` on your HTTPS static host and use the same account on both devices. The configured app polls for external changes and guards saves with a revision number. A conflicting edit prompts a refresh and retry.
5. In Character, enter your public Lodestone profile URL or ID and refresh. Imported identity and job levels live separately from manual unlocks, society reputation, and delivery progress. Each account has one character in this release. A linked tracker accepts refreshes of that same Lodestone ID.

## Development

```sh
npm run build
npm run check
npm run lint
npm run format
npm test
```

To select a calculation by name, use `node --test --test-name-pattern="reset" tests/*.test.ts`. Tests run with Node’s built-in TypeScript support. The suite covers planner calculations only.

The [implementation plan](docs/implementation-plan.md) describes the intended behavior. The catalog, society data and period calculations live in `src/planner/`; the browser screens in `src/ui/`; the Supabase client in `src/backend/`. To add a module, add its ID, catalog entry, task generator and settings fields. Use a stable per-period task ID so configuration changes preserve completions.

Society data includes rank-dependent daily quest givers, reputation yields and settlement locations. See the [allied society quest tables](https://ffxiv.consolegameswiki.com/wiki/Allied_Society_Quests) for the underlying game data. The scheduler favors longer remaining reputation chains and higher-yield quests. Duration estimates can be adjusted in each module.

Society Quests defaults to **Unlock mounts first**. The planner targets the reputation rank required for each included, unlocked society's mounts, then resumes toward max rank. Societies with more than one mount use the highest rank required. The planner uses reputation to determine when mounts are available for purchase.
