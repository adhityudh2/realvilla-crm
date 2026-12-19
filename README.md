# REALVILLA CRM

A custom CRM for the REALVILLA real estate agency: buyers, owners, properties, deals, documents,
calendar, marketing and reporting, kept in sync with the REALVILLA website (Sanity).

The product brief is the source of truth for scope. Work is delivered in the phases it lists
(Phase 0 Foundation to Phase 7 Integrations); see [docs/PHASES.md](docs/PHASES.md) for status.

## CRM v2 design

The [CRM v2 technical specification](docs/v2/README.md) describes the proposed workflows, data model,
permissions, API contracts, migration plan and acceptance tests in Indonesian. Its phase numbers refer
to the v2 roadmap. Start with the [v1 to v2 code map](docs/v2/10-code-map.md) for source references,
proposed replacements, database constraints and test changes. The specification does not change the running application.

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

### Property location map

Set `VITE_GOOGLE_MAPS_API_KEY` in `packages/front/.env.local` for local development and in the Vercel project before building.
Use a Maps JavaScript API browser key restricted to the CRM's website origins. Vite includes this key in the browser bundle.
Optionally set `VITE_GOOGLE_MAPS_MAP_ID` to your own Google map ID for advanced markers. The picker defaults to Google's
demo map ID. Latitude and longitude can still be entered manually if the map is unavailable.

## The app

`packages/front` is a React app (Vite). In development it calls the API through Vite's proxy, so the session
cookie stays on one origin. It is in English and Spanish; each user picks a language in their profile.
Built so far: sign-in with two-step, invitations, password reset, profile and sessions, the admin
settings (users, roles and permissions, pipelines, lists, tags, fields, website, agency, activity log),
properties (list, detail, photos, website attributes, sharing, price history, publishing), buyers and owners
(list and board by stage, record page with timeline, consent, search criteria, portal links, linked properties,
team, merge), the website leads inbox, in-app notifications and the spreadsheet import (Settings, Import contacts),
and the daily work: the calendar (day, week, month, team view, clash warnings, viewing confirmations and reports),
tasks (own and delegated, repeating), the home page's day, matching buyers and properties with a send preview, and
the automation rules (Settings, Automations), and deals: offers and counter-offers, the stages from reservation to
deed with their required fields and documents, deposits, commission splits (Settings, Commissions), the documents
library with versions and expiry dates, and the owner report (print to PDF or email). And marketing: a studio on each property that
draws social posts (Instagram square, portrait, carousel and story, Facebook), a brochure, a presentation and a
valuation pack with comparables, from agency or personal templates and the brand kit, in Spanish or English. Pictures
and PDFs are drawn in the browser; the library keeps them with their caption and an optional approval step. Posts are
downloaded with the caption ready to paste; once Instagram and Facebook are switched on in Settings, Integrations
(a Meta Business app reviewed by Meta), they can also be published from the library. And reports: a dashboard (Dashboard in the menu) that shows
an admin or manager the whole agency, or one agent, and an agent their own figures, for this month, quarter, year or
chosen dates against the period before, with print to PDF and, for admins, an Excel download. On the 1st of each
month the admins get last month's summary by email (Settings, Agency, Reports; it needs RESEND_API_KEY). The
financial advisor signs in to a page of the buyers given to them; a buyer can only be given to the advisor after
agreeing to it, every record the advisor opens is logged, and the agent is told when the mortgage status changes.
Integrations (Settings, Integrations) are switched on one by one, and their keys are kept encrypted with APP_SECRET.
Portal feeds give each portal (Idealista, Fotocasa, Habitaclia, Pisos.com, Kyero, thinkSPAIN) its own address with
a Kyero v3 XML feed of the properties chosen for it on the property page. Document templates (Settings, Document
templates) are filled from a property, deal, buyer or owner, checked, then printed or kept as a PDF; the starter
templates carry sample wording that the agency's lawyer replaces. E-signature sends a PDF or Word document from its record to
Signaturit or DocuSign and keeps the signed copy as a new version. WhatsApp Business sends approved templates:
viewing reminders before each viewing and, from a property's matching buyers, new listing alerts to buyers with
marketing consent; replies go on the buyer's timeline and STOP or BAJA ends them. Each person can connect their own
Google or Outlook calendar in My profile: CRM appointments are copied there and kept up to date, changes made there
come back, and their own events show in the CRM calendar (private ones only as busy). From the marketing library, an
approved picture or carousel can be published now or scheduled on the agency's Instagram and Facebook page.
A staging copy with made-up demo data runs at https://realvilla-crm-front.vercel.app (see [docs/STAGING.md](docs/STAGING.md)).
Older pictures of every screen are in [docs/screenshots](docs/screenshots).
See [docs/PHASES.md](docs/PHASES.md) for what comes next.

## The website link (Sanity)

Each CRM property is one listing on the website, which Sanity stores as two documents (English and Spanish)
joined by a `translation.metadata` document. The sync lives in `packages/server/src/modules/website`.

- **Import** (Settings, Website): reads every listing into the CRM, joining the two languages, and loads the
  website's property categories (as property types) and attributes. It only reads. Running it again updates
  what changed. Reference codes already used on the website are reserved, so the CRM never issues them again.
- **CRM to website**: publishing writes both language documents. Roles that publish directly put changes live;
  roles that publish "for approval" save a Sanity draft, and the live page stays as it was until a manager
  publishes. Taking a listing off the website moves its content to a draft, so nothing is lost. New photos stay
  in the CRM until the listing is sent, then upload to Sanity's asset store.
- **Website to CRM**: Studio changes arrive by webhook (`POST /api/webhooks/sanity`, signed with
  `SANITY_WEBHOOK_SECRET`; set the webhook in sanity.io/manage with the projection `{_id}`) or by the live
  listener (`SANITY_LISTEN=true`). Draft edits in Studio only flag the listing as having changes to review.
- **Safety switch**: `SANITY_WRITES` is `test-only` by default. In that mode the CRM writes only listings it
  created whose English title starts with `[TEST]`, so real listings cannot be changed by mistake. Set it to
  `on` only when the team starts using the CRM for real.
- Without `SANITY_API_TOKEN` the CRM can still read the public dataset (import works, Studio drafts are not
  visible), but it cannot write.
- **Property attributes**: Settings › Website › New attribute adds a `propertyMeta` document to the dataset in
  `SANITY_DATASET` and copies the catalog again, so the attribute is on the property form, the listing and buyer
  criteria at once. It starts hidden from the website's search filters (set those in Studio). It needs only the
  token: `SANITY_WRITES` governs listings, not attributes.
- Behind an HTTP proxy, start the server with `NODE_USE_ENV_PROXY=1` so Node's `fetch` uses it.

## Website leads

The website's forms (contact, property enquiry, valuation, mortgage study, offer) send each submission to the CRM
as well as by email. The CRM matches it to an existing buyer or owner by phone or email, or creates one, assigns
an agent by the agency rule (property agent, area, turns or manual), logs it on the timeline, stores the consent
the person gave with the wording they saw, and notifies the agent.

- `POST /api/webhooks/website/leads`: `multipart/form-data` with a `data` field (the JSON submission) and up to two
  files, `receipt` and `offerPdf`. The header `x-realvilla-signature: t=<unix ms>,v1=<base64url HMAC-SHA256 of
  "<t>.<data>">` uses `LEADS_WEBHOOK_SECRET`; requests older than 5 minutes are refused. `data` carries `id` (the
  website's own id, so a resend is not stored twice), `form`, `name`, `email` or `phone`, and optionally `message`,
  `submittedAt`, `propertyCode`, `municipality`, `propertyType`, `propertyCategoryId`, `address`, `latitude`, `longitude`, `locale`, `pageUrl`, `consent` (`privacy`, `contact`,
  `marketing`, and `wording` with the text shown), `offer`, and `files` (`field`, `sha256`, `fileName` of each file).
- `POST /api/webhooks/website/events`: JSON `{type: "whatsapp_click" | "phone_click" | "email_click",
  propertyCode, path, locale}`, signed the same way over the raw body. Clicks are anonymous and counted on the
  property.
- The same secret goes in the website's environment as `CRM_LEADS_SECRET`, with `CRM_URL`.
- Every submission is kept in the leads inbox (`/leads`), including the ones that failed, which managers can retry.

## Importing contacts

Settings, Import contacts takes an Excel (.xlsx) or CSV file of buyers or owners. Column titles in Spanish or
English are matched to fields automatically and can be changed. The check step shows which rows are new, which
people are already in the CRM (or appear twice in the file) and which rows have errors, before anything is saved.
People already in the CRM can be skipped, have only their empty fields filled, or be added again.

## Tests

```bash
pnpm test   # unit tests (access engine) and API tests against the realvilla_crm_test database
```

On every pull request GitHub Actions also runs:

- **Sanity sync (crm-dev)**: the real round trip with Sanity on the `crm-dev` dataset, using the repository secret
  `SANITY_API_TOKEN`. It only writes documents marked [TEST] and never touches the production dataset.
The **UI screenshots** workflow no longer runs on pull requests, because the staging copy shows the live UI. It can
still be started by hand (Actions, UI screenshots, Run workflow): it builds the app on an empty database, fills it with
made-up demo data (`packages/server/scripts/demo-seed.js` and `packages/front/scripts/ui-screenshots.mjs`), photographs
the main screens and commits them to `docs/screenshots`. The demo seed refuses to run against the real database.

The clickable staging copy on Vercel deploys from `main`: see [docs/STAGING.md](docs/STAGING.md).

## Backups

`scripts/backup.sh` writes a compressed `pg_dump` to `backups/` and deletes dumps older than 30 days.
`scripts/restore.sh <file>` restores one into a database of your choice, so restores can be tested
without touching the live database. Schedule the backup daily with cron or the host's scheduler.

## Error monitoring

Server errors are logged and, when `ALERT_EMAIL` is set, emailed to the developer (at most one email per
distinct error per hour).
