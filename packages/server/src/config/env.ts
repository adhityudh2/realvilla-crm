import 'dotenv/config';
import { z } from 'zod';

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
  MAIL_FROM: z.string().default('REALVILLA CRM <crm@example.com>'),
  /** Developer address that receives server error alerts. */
  ALERT_EMAIL: z.string().email().optional(),
  LOG_LEVEL: z.enum(['error', 'warn', 'log', 'debug']).default('log'),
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
