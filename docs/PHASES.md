# Build phases

From the product brief. Each phase ends with a check that Luis can do himself.

| Phase | Scope | Done when | Status |
|---|---|---|---|
| 0 | Foundation: sign-in with two-step, users, roles and permissions, pipelines, lists, tags, custom fields, agency settings, activity log, backups | Luis can sign in, create users and roles, and set up pipelines and lists himself. | Built, waiting for review |
| 1 | Properties and the website: property records, import from Sanity (EN + ES), CRM writes to Sanity, Sanity changes come back, reference codes | All current listings are in the CRM, and a change made in the CRM shows on the website. | Built; writing to the live website waits for a Sanity token |
| 2 | Buyers, owners and leads: contacts import, website forms create leads, duplicates, consent | Luis’s existing contacts are imported and every website form arrives in the CRM as a lead. | |
| 3 | Daily work: calendar, tasks, visits, matching buyers to homes | Agents can run their whole working day from the CRM. | |
| **Release 1** | First version used by the team | | |
| 4 | Deals: offers, reservations, deeds, documents, commissions | A sale can be followed from first offer to deed, with commissions calculated. | |
| 5 | Marketing: social posts and brochures from a property | Any listing can be turned into a social post and a brochure from its property page. | |
| 6 | Dashboard and the financial advisor’s workspace | Luis sees the state of the agency on one screen and the advisor can work on assigned buyers. | |
| 7 | Integrations managed from admin settings | Each integration can be switched on and managed from the admin settings. | |

## Phase 0 checks

- API tests (`pnpm test`): invite and first sign-in of the Super Admin with forced two-step setup, CSRF protection,
  inviting an agent, agents kept out of admin settings, roles copied and edited, pipelines, lists, tags and custom
  fields, agency settings, two-step at sign-in, lockout after 5 wrong passwords, password reset, the last Super
  Admin cannot be removed, deactivation ends sessions at once, the activity log cannot be edited.
- Access engine unit tests: own / assigned / all scopes, colleague visibility (private, limited, open), sensitive
  field groups, Super Admin bypass.

## Phase 1 checks

- API tests (`pnpm test`, with an in-memory Sanity): import of website listings joining English and Spanish without
  writing anything, reference codes never reused, agents' requests to go live sent for approval with required fields
  checked, agents limited to their own and shared listings, real listings never written in test-only mode, a test
  listing published in both languages with its photo and translation link, an agent's change saved as a draft for
  review, signed Studio webhooks updating the CRM, unpublishing keeping a draft, and the activity history.
- Read-only import from the real website (17 December 2026): 8 published listings (RV0005 to RV0015) imported with
  both languages, prices, statuses, municipalities, characteristics, attributes and photos; a second run changed
  nothing. Studio drafts need the token to be read.
