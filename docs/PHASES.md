# Build phases

From the product brief. Each phase ends with a check that Luis can do himself.

| Phase | Scope | Done when | Status |
|---|---|---|---|
| 0 | Foundation: sign-in with two-step, users, roles and permissions, pipelines, lists, tags, custom fields, agency settings, activity log, backups | Luis can sign in, create users and roles, and set up pipelines and lists himself. | Built, waiting for review |
| 1 | Properties and the website: property records, import from Sanity (EN + ES), CRM writes to Sanity, Sanity changes come back, reference codes | All current listings are in the CRM, and a change made in the CRM shows on the website. | Built; writing to the live website waits for a Sanity token |
| 2 | Buyers, owners and leads: contacts import, website forms create leads, duplicates, consent | Luis’s existing contacts are imported and every website form arrives in the CRM as a lead. | Built; the website side is ready in realvilla-web and needs the shared secret and a deploy. Importing Luis's contacts waits for his file |
| 3 | Daily work: calendar, tasks, visits, matching buyers to homes | Agents can run their whole working day from the CRM. | Built, waiting for review. Google and Outlook calendar sync is built in phase 7 |
| **Release 1** | First version used by the team | | |
| 4 | Deals: offers, reservations, deeds, documents, commissions | A sale can be followed from first offer to deed, with commissions calculated. | Built, waiting for review. On staging, uploaded files do not last (see docs/STAGING.md) |
| 5 | Marketing: social posts and brochures from a property | Any listing can be turned into a social post and a brochure from its property page. | Built, waiting for review. Posting straight to Instagram and Facebook is built in phase 7 |
| 6 | Dashboard and the financial advisor’s workspace | Luis sees the state of the agency on one screen and the advisor can work on assigned buyers. | Built, waiting for review. The monthly summary email needs the email key (RESEND_API_KEY) to go out |
| 7 | Integrations managed from admin settings | Each integration can be switched on and managed from the admin settings. | In progress. Built: Settings, Integrations (keys kept encrypted), portal feeds, document templates, e-signature (Signaturit or DocuSign), WhatsApp Business, Google and Outlook calendar sync, and Instagram and Facebook publishing. Each still needs the agency's own accounts to be tried for real |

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

## Phase 2 checks

- API tests (`pnpm test`): an agent adds a buyer; a second agent adding the same phone is stopped (or joins as a
  collaborator, depending on the agency setting); limited colleague visibility shows only name, stage and agent; the
  financial advisor sees only assigned buyers; stage rules (a loss needs a reason, on hold needs a follow-up date,
  the second stage marks the lead as contacted); timeline and consent records; portal links grouped and sent as one
  WhatsApp message; owner shares capped at 100%.
- Website leads: unsigned or stale requests refused; a property enquiry goes to that property's agent and a resend is
  not stored twice; a known person writing again is matched and reopened instead of duplicated; round-robin
  assignment; a valuation request becomes an owner with the valuation fields filled; an offer with its PDF receipt
  is stored as a private document (the ID number and the file only for roles that may see documents; a wrong file
  hash is refused); WhatsApp clicks are counted on the property.
- Background checks: a lead not contacted within the set working hours is escalated once; exclusivity reminders
  are sent once per threshold; merging two records keeps the timeline and consents.
- Spreadsheet import: a CSV with a new person, a person already in the CRM, the same person twice and a row with
  an error is previewed and imported as 1 created, 2 skipped and 1 failed; a second run is refused.

## Phase 3 checks

- API tests (`pnpm test`): a buyer is matched to the available properties that fit their search; the matches message
  is written in the buyer's language and the send is logged; a viewing needs a property and a buyer and is logged on
  both; a clash for the same agent or the same property is warned about unless forced; each agent's calendar stays
  private while a manager sees the team; the viewing confirmation is written in the buyer's language; the viewing
  report is taken and a buyer who did not like a home is not offered it again; an agent plans their own day; a
  manager delegates a task and hears back when it is done; the follow-up rules make each task once, and only for the
  rules that are on.
- Real Sanity sync (GitHub Actions, dataset `crm-dev`, on every pull request): catalog read, a listing not marked
  [TEST] refused, a [TEST] listing published in both languages with its photo and translation link, an agent's change
  kept as a draft until a manager publishes it, an edit made in Sanity coming back through the signed webhook, and
  unpublishing moving the listing back to a draft. The production dataset is only read.
- Screens (GitHub Actions, made-up demo data): calendar by day, week and month and the team view, the appointment
  card with the buyer confirmation, tasks (own and team), the home page's day, buyer matches with the send preview,
  the tasks and appointments tab on records, matching buyers on a property, and the automation rules. The pictures
  are in [docs/screenshots](screenshots).

## Phase 4 checks

- API tests (`pnpm test`): a deal starts from a buyer, a property and an offer, takes the owner from the property and
  the seller's fee from the owner's agreement, and moves the buyer and owner stages; an offer's expiry becomes a task;
  offer rounds and counter-offers are kept and accepting one sets the agreed price; each stage asks for its fields
  (reservation deposit and date, arras deposit and dates, notary, deed) and lists the documents still missing;
  documents are kept on a record with versions, checked by file type, hidden from roles that may not see them, and
  signed only with who signed and when; commission splits must add up to 100% and only a manager edits them, while
  an agent sees their own share; a deal that falls through needs a reason and what happens to the deposit, and frees
  the property, the buyer and the owner; a website offer becomes a deal with its deposit receipt; the owner report
  leaves out buyer names and is emailed in the owner's language.
- Screens (staging, made-up demo data): deals as a list, a board by stage and a commissions view; the deal page with
  its stage bar, offers, missing documents, key dates, commission split and timeline; the documents page with
  expiring documents; deals and documents tabs on buyers, owners and properties; the owner report with print to PDF
  and email; commission settings with split templates.

## Phase 5 checks

- API tests (`pnpm test`): the starter templates are added once and the financial advisor has no studio; templates
  are the agency's or a person's own, an agent copies an agency template to change it and cannot edit the agency's
  one; only roles that edit brand templates change the brand kit and upload the logo, and only an admin switches
  approval on; the studio reads a property's details, photos (resized) and the agent; comparables come from similar
  properties in the same area with the average price per m² and a suggested price; with approval on, an agent's
  material waits and cannot be downloaded until a manager approves it, a request for changes needs a note and tells
  the author, and a carousel is kept and deleted as one set.
- Screens (staging, made-up demo data): the Marketing tab on a property with its library and the Create button; the
  studio with Instagram square, portrait, carousel, story and Facebook sizes, three designs, six messages (just
  listed, price reduced, open house, reserved, sold, featured), Spanish or English, photo choice and order, a QR code
  to the listing, the caption filled from the property, download and save to the library; the brochure, the
  presentation and the valuation pack as PDF; the Marketing page with the library (filters, approval, download,
  caption copy), templates and the brand kit.

## Phase 6 checks

- API tests (`pnpm test`): a manager sees the whole agency and can pick one agent, an agent sees only their own
  figures and cannot ask for someone else's; this month, quarter, year and custom dates each compare with the period
  before; only an admin downloads the Excel file and the download is in the activity log; the monthly summary goes
  out once on the 1st after 08:00 in the agency's time zone, not twice, and not when it is switched off; the
  financial advisor has no dashboard, can only be given a buyer who agreed to it, only sees the buyers given to them,
  every record they open is in the activity log, the agent is told when they change the mortgage status, and a buyer
  who withdraws consent is taken away from the advisor at once.
- Screens (staging, made-up demo data): the agency dashboard for Luis and the manager (new leads, buyers and owners
  by stage, listings, offers, deals, commissions expected, invoiced and received, the funnel from lead to purchase,
  lead sources, what needs attention, coming deadlines, the team table), each figure opening the matching list; the
  same page for an agent with only their own figures; printing to PDF; the Excel download for an admin; Settings,
  Agency, Reports to switch the monthly email on or off and send last month's to yourself; the advisor's home page
  with their buyers and mortgage status, and a buyer's page as the advisor sees it.

## Phase 7 checks (part 1)

- API tests (`pnpm test`): only an admin sees and changes the integrations, and a saved key is never sent back, only
  whether it is set; an integration cannot be switched on until its required fields are filled; each portal has its
  own feed address with the agency's key, a wrong key or a portal that is switched off gets the same "not found", and
  a new key stops the old addresses; only available or reserved properties with a price that were chosen for that
  portal are in its feed; a document template is filled from the record through the same field permissions as the
  record page, custom fields work, the sample wording is flagged, and each fill is in the activity log.
- Screens (staging, made-up demo data): Settings, Integrations with each integration's switch, its settings, what
  the agency needs to get from the provider, and the feed address for each portal with a copy button; Settings,
  Document templates with the three starter templates (sample wording until the agency's lawyer replaces it), the
  editor with the merge fields to click in; the Property portals box on a property; Create from a template in the
  Documents tab of a property, buyer, owner or deal, with print and save as PDF in the documents.

## Phase 7 checks (part 2)

- API tests (`pnpm test`, the signature service and WhatsApp are stand-ins): a PDF or Word document is sent for
  signature to one or more people with their own email address, only one request is open per document, and the
  document shows as sent for signature; a callback from the service with a wrong key is turned away, with the right
  key the CRM asks the service itself, then keeps the signed copy as a new version and marks the document signed;
  a request can be checked or cancelled, and a cancelled one puts the document back to draft. WhatsApp cannot be
  switched on without its keys; Meta's address check needs the verify token shown in Settings; a new listing alert
  reaches only buyers with marketing consent, a number and no opt-out, and each buyer once per home; a viewing
  reminder goes once per buyer and viewing; a refused send is kept with WhatsApp's reason; callbacks must be signed
  with the app secret, delivery updates are kept, and a reply of STOP or BAJA stops automatic messages.
- Not yet tried against the real services: both need the agency's own accounts (a Signaturit key, or a DocuSign app
  with consent, and a WhatsApp Business number with approved templates). The sandbox of each should be tried first.
- Screens: Settings, Integrations shows the DocuSign fields only when DocuSign is chosen, and the WhatsApp callback
  address and verify token to paste in Meta's app; Sign on a PDF or Word document opens the signers, the message and
  the list of requests; on a property's matching buyers, the agent ticks buyers and sends the WhatsApp alert, then
  sees who got it and why the others did not.

## Phase 7 checks (part 3)

- API tests (`pnpm test`, Google's calendar is a stand-in): a calendar can be connected only after an admin switches
  it on, and only with the return answer made for that person in the last 15 minutes; a refusal, a wrong code or
  someone else's answer connects nothing; only the encrypted refresh token is kept. A new CRM appointment is copied
  to the owner's and each attendee's calendar, a change is copied again, and a cancelled or deleted one is removed.
  From the calendar, a moved appointment moves in the CRM without being sent straight back, the person's own events
  come in as their appointments (a private one only as "Ocupado"), one deleted there is removed, and a CRM
  appointment deleted there is cancelled and its owner told; when the read has to start again, events no longer
  there are removed. When access is withdrawn the calendar shows as needing to be connected again and the person is
  told. Disconnecting removes the events that came in and stops the copies.
- Not yet tried against the real services: Google needs an OAuth client with the Calendar API, and Microsoft an
  Entra app with Calendars.ReadWrite, User.Read and offline_access, each with the return address shown in Settings.
  While the Google app is in testing, only its test users can connect.
- Screens: Settings, Integrations shows the return address with a Copy button for each calendar; My profile shows
  Connect, Sync now and Disconnect for each calendar switched on, with the account and the last sync.

## Phase 7 checks (part 4)

- API tests (`pnpm test`, Meta is a stand-in that fetches the pictures as Meta does): publishing is closed until an
  admin saves the page ID, the Instagram account ID and the page token; only people who approve marketing can
  publish, only approved pictures go out, a story goes only to Instagram and PDFs go nowhere. A post goes out now or
  at a chosen time up to 75 days ahead, a carousel goes as one post, and the same picture is not scheduled twice to
  the same place. A scheduled post can be cancelled; when the time comes it goes out once, with its link kept. Meta's
  reason is kept when it fails, the author is told, and it can be tried again. A picture sent back for changes after
  it was scheduled does not go out, and a publish stopped halfway is marked failed instead of repeated. Meta takes
  each picture from a signed address that expires after a day and stops working once the picture is not approved.
- Not yet tried against Meta: it needs a Meta app reviewed for page and Instagram publishing, the agency's
  Facebook page with its Instagram professional account linked, and a long-lived page token.
- Screens: in the marketing library, an approved picture has Publish (for the people who approve), which opens the
  places, the caption with its length, now or later, and the posts already made with their status and link.
