import 'dotenv/config';
import { z } from 'zod';
import { websitePath } from '@realvilla/shared';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3001),
  DATABASE_URL: z.string().default('postgres://realvilla:realvilla@localhost:5432/realvilla_crm'),
  /** Used to encrypt two-factor secrets and sign tokens. 32+ random characters. */
  APP_SECRET: z.string().min(32, 'APP_SECRET must be at least 32 characters'),
  /** Public URL of the CRM front end, used in emails and CORS. */
  FRONT_URL: z.string().url().default('http://localhost:5173'),
  /** Extra allowed browser origins, comma separated. */
  CORS_ORIGINS: z.string().default(''),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  RESEND_API_KEY: z.string().optional(),
  /** 1 on a throwaway demo database (staging). Its made-up people get their sign-in code on screen. */
  DEMO_DATABASE: z.string().optional(),
  // The website sends from this address through the same Resend account, so its domain is already verified there.
  MAIL_FROM: z.string().default('REALVILLA CRM <hello@realvilla.es>'),
  /** Developer address that receives server error alerts. */
  ALERT_EMAIL: z.string().email().optional(),
  LOG_LEVEL: z.enum(['error', 'warn', 'log', 'debug']).default('log'),
  /** Folder for uploaded files (photos). Keep it outside any public web folder. */
  STORAGE_DIR: z.string().default('./storage'),
  /** fs: files on disk in STORAGE_DIR. db: files in Postgres (default on Vercel, whose disk does not last). */
  STORAGE_DRIVER: z.enum(['fs', 'db']).optional(),

  // ---- Website (Sanity) ----
  SANITY_PROJECT_ID: z.string().default('c8xelbhk'),
  SANITY_DATASET: z.string().default('production'),
  SANITY_API_VERSION: z.string().default('2025-02-19'),
  /** A Sanity robot token with Editor rights, kept on the server only. Without it the website link is off. */
  SANITY_API_TOKEN: z.string().optional(),
  /** Secret set on the Sanity webhook, used to check that notices really come from Sanity. */
  SANITY_WEBHOOK_SECRET: z.string().optional(),
  /** Keep a live connection to Sanity for Studio changes (alternative to the webhook). */
  SANITY_LISTEN: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  /**
   * Which writes to Sanity are allowed:
   *  off       - none
   *  test-only - only properties whose English title starts with "[TEST]" and whose Sanity documents the CRM created
   *  on        - all (production)
   */
  SANITY_WRITES: z.enum(['off', 'test-only', 'on']).default('test-only'),
  /**
   * Shared secret the website uses to sign the leads it sends from its forms.
   * Set the same value as CRM_LEADS_SECRET on the website. Without it the leads address is closed.
   */
  LEADS_WEBHOOK_SECRET: z.string().min(24).optional(),
  /** Run the lead escalation and reminder checks every few minutes. */
  BACKGROUND_JOBS: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  /**
   * Secret Vercel sends with its scheduled call to /api/jobs/cron (Authorization: Bearer <secret>).
   * Without it that address is closed; the background jobs still run from the CRM's open pages.
   */
  CRON_SECRET: z.string().min(16).optional(),
  /** Website address, used for links to a listing. */
  WEBSITE_URL: z.string().url().default('https://realvilla.es'),
});

export type Env = z.infer<typeof schema>;

// Treat empty values in .env as unset.
const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ''));
const parsed = schema.safeParse(raw);
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('Invalid environment:', parsed.error.flatten().fieldErrors);
  throw new Error('Invalid environment configuration');
}

export const env: Env = parsed.data;
export const isProd = env.NODE_ENV === 'production';

const PRODUCTION_WEBSITE = 'https://realvilla.es';
/**
 * The public website that shows this CRM's listings, or null when it has none.
 * Outside production writes ("off" or "test-only") the listings go to a test dataset that the live
 * site never reads, so a link to the production address would open the wrong page. Point WEBSITE_URL
 * at the matching preview site to get links back there.
 */
export function websiteBase(): string | null {
  const url = env.WEBSITE_URL.replace(/\/+$/, '');
  if (env.SANITY_WRITES !== 'on' && url === PRODUCTION_WEBSITE) return null;
  return url;
}

/** The listing's page on the public website, or null while it is not live there (or this CRM has no website). */
export function listingUrl(p: { reference: string; websiteState: string }, locale: 'en' | 'es'): string | null {
  const base = websiteBase();
  return base && p.websiteState === 'published' ? `${base}${websitePath(p.reference, locale)}` : null;
}

/** Why a listing has no website link, for the agent who shares it. */
export function noLinkReason(p: { websiteState: string }): 'no_website' | 'not_live' | null {
  if (!websiteBase()) return 'no_website';
  return p.websiteState === 'published' ? null : 'not_live';
}
