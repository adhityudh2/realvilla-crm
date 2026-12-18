# Staging copy on Vercel

A clickable copy of the CRM for review, with made-up demo data. It is not the real CRM: every deploy wipes its
database and fills it again with demo data.

The live staging copy is the Vercel project `realvilla-crm-front`: https://realvilla-crm-front.vercel.app. It deploys
`main` automatically.

## How it is built

- `vercel.json`: the React app is served from `packages/front/dist`; every `/api/...` request goes to one
  serverless function (`api/index.js`, which loads `packages/server/src/serverless.ts`).
- `scripts/vercel-build.sh`: builds the three packages. With `DEMO_DATABASE=1` it then wipes the staging database,
  runs the migrations and adds the demo team, buyers, owners, tasks and appointments. The website listings are read
  from the live website (read only, nothing is written there).
- Background jobs (lead escalation, automations) do not run here, because a serverless function only runs while it
  answers a request. Uploaded photos and documents are kept only for a short while (`/tmp`), so on staging a file can disappear after upload; the real server keeps them on disk.

## Vercel project settings

- Root directory: the repository root. Framework preset: Other. Build, install and output settings come from
  `vercel.json`.
- Production branch: `main` (or deploy the branch being reviewed).

## Environment variables

| Name | Value | Secret |
|---|---|---|
| `DATABASE_URL` | Connection string of the staging Neon database (with `sslmode=require`). The database name must not be `realvilla_crm`: the demo seed refuses that name, because every deploy wipes the database. The live staging uses `realvilla_demo` | yes |
| `APP_SECRET` | A random string of 48 characters or more, made once | yes |
| `DEMO_PASSWORD` | The password for signing in to the demo accounts, 12 characters or more | yes |
| `SANITY_API_TOKEN` | Sanity token that can write to the `crm-dev` dataset | yes |
| `DEMO_DATABASE` | `1` | no |
| `NODE_ENV` | `production` | no |
| `BACKGROUND_JOBS` | `false` | no |
| `SANITY_DATASET` | `crm-dev` | no |
| `SANITY_WRITES` | `test-only` | no |
| `COOKIE_SECURE` | `true` | no |
| `STORAGE_DIR` | `/tmp/realvilla-storage` | no |
| `FRONT_URL` | The project's address, for example `https://realvilla-crm-staging.vercel.app` | no |
| `CRON_SECRET` | A random string of 32 characters or more. Vercel sends it with the daily call to `/api/jobs/cron`; without it that address stays closed | yes |
| `ENABLE_EXPERIMENTAL_COREPACK` | `1` (so Vercel uses the pnpm version in `package.json`) | no |

## Background jobs

The API keeps no timers here (`BACKGROUND_JOBS=false`). Lead alerts, reminders, automations, calendar, e-signature and
social sync, the website's attribute list and the monthly summary run from `/api/jobs`: the CRM's open pages ask for
the due work every five minutes, and Vercel calls `/api/jobs/cron` once a day (`vercel.json`) for nights and quiet days.
Each job runs only when it is due, and a Postgres lock keeps two calls from running them at once.

The production deployment never wipes its database, whatever `DEMO_DATABASE` says (`scripts/vercel-build.sh`).

## Demo accounts

Sign in with `DEMO_PASSWORD` as:

- `admin@demo.realvilla.test`: Luis Demo, main admin. Asks to set up two-step sign-in on first use, as the real
  CRM does for admins.
- `manager@demo.realvilla.test`: Marta Ruiz, manager. Sees the whole team.
- `agent@demo.realvilla.test` and `agent2@demo.realvilla.test`: Carlos Pérez and Lucía Gómez, agents.
- `advisor@demo.realvilla.test`: Pablo Navarro, the financial advisor. Asks to set up two-step sign-in on first use
  like the admin, then sees only the two buyers who agreed to work with him.
