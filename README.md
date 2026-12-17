# REALVILLA CRM

A custom CRM for the REALVILLA real estate agency: buyers, owners, properties, deals, documents,
calendar, marketing and reporting, kept in sync with the REALVILLA website (Sanity).

The product brief is the source of truth for scope. Work is delivered in the phases it lists
(Phase 0 Foundation to Phase 7 Integrations); see [docs/PHASES.md](docs/PHASES.md) for status.

## Architecture

Modelled on [Twenty](https://github.com/twentyhq/twenty)'s architecture, rebuilt smaller:

| Part | Stack |
| --- | --- |
| `packages/server` | NestJS 11 REST API, TypeORM, PostgreSQL 16 |
| `packages/front` | React 19 + Vite, React Router, TanStack Query, Tabler icons |
| `packages/shared` | Types and rules shared by both: field types, permission model, access engine, defaults |

Key ideas:

- **Metadata-driven objects.** Objects (buyer, owner, property, deal…), field groups, fields, pipelines,
  lists and tags are rows in metadata tables. Standard fields are real columns; admin-created custom
  fields live in each record's `custom` JSON column and are validated against their metadata.
- **Own permission engine** (`packages/shared/src/access.ts`). Permission = object + action + scope
  (`none` / `own` / `assigned` / `all`), plus per-role access to sensitive field groups
  (buyer finances, owner confidential data, commissions, ID and financial documents), plus role flags
  (manage users, reassign, publish to website…). The colleague-visibility setting (private / limited / open)
  decides what agents see of each other's buyers and owners. Twenty keeps row-level permissions in its
  paid Enterprise edition, so this engine is written from scratch.
- **Security.** Argon2id passwords, TOTP two-factor sign-in (required for Super Admin and the financial
  advisor role by default), opaque session cookies stored hashed in the database, idle timeout,
  lockout after 5 failed sign-ins, CSRF header check, rate limits, immutable audit log
  (a database trigger blocks updates and deletes).

## Licence: AGPL-3.0

This project includes code adapted from Twenty, which is licensed under the GNU Affero General Public
License v3.0. The REALVILLA CRM is therefore also licensed under **AGPL-3.0** (see [LICENSE](LICENSE)).
Files adapted from Twenty say so in a header comment. No file marked `@license Enterprise` in Twenty
has been copied.

What AGPL-3.0 means in practice: anyone who uses the CRM over a network (Luis, the agents, the financial
advisor) is entitled to receive the corresponding source code of the version they use, including our
changes. Keep this repository (or an archive of it) available to them on request, keep the licence
and copyright notices, and do not add terms that restrict those rights.

## Run it locally

Requirements: Node 22+, pnpm 10, PostgreSQL 16.

```bash
pnpm install
cp packages/server/.env.example packages/server/.env   # then set APP_SECRET (openssl rand -hex 32)

# database (adjust to your local Postgres)
createuser realvilla && psql -c "ALTER USER realvilla PASSWORD 'realvilla'"
createdb -O realvilla realvilla_crm && createdb -O realvilla realvilla_crm_test

pnpm --filter @realvilla/shared build
pnpm --filter @realvilla/server build
pnpm db:migrate
pnpm db:seed
pnpm --filter @realvilla/server create-admin --email you@example.com --name "Your Name"

pnpm dev    # API on :3001, app on :5173
```

`create-admin` prints an invitation link. Open it to set the Super Admin password and two-factor sign-in.
Without `RESEND_API_KEY`, all emails (invitations, password resets) are printed in the server log instead
of being sent.

## The app

`packages/front` is a React app (Vite). In development it calls the API through Vite's proxy, so the session
cookie stays on one origin. It is in English and Spanish; each user picks a language in their profile.
Built so far: sign-in with two-step, invitations, password reset, profile and sessions, and the admin
settings (users, roles and permissions, pipelines, lists, tags, fields, agency, activity log).
See [docs/PHASES.md](docs/PHASES.md) for what comes next.

## Tests

```bash
pnpm test   # unit tests (access engine) and API tests against the realvilla_crm_test database
```

## Backups

`scripts/backup.sh` writes a compressed `pg_dump` to `backups/` and deletes dumps older than 30 days.
`scripts/restore.sh <file>` restores one into a database of your choice, so restores can be tested
without touching the live database. Schedule the backup daily with cron or the host's scheduler.

## Error monitoring

Server errors are logged and, when `ALERT_EMAIL` is set, emailed to the developer (at most one email per
distinct error per hour).
