// API tests run against a separate database so they never touch development data.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://realvilla:realvilla@localhost:5432/realvilla_crm_test';
process.env.APP_SECRET = process.env.APP_SECRET || 'test-secret-test-secret-test-secret-123456';
process.env.RESEND_API_KEY = '';
process.env.ALERT_EMAIL = '';
process.env.SANITY_API_TOKEN = '';
process.env.SANITY_WRITES = 'test-only';
process.env.SANITY_WEBHOOK_SECRET = 'test-webhook-secret';
process.env.SANITY_LISTEN = 'false';
process.env.STORAGE_DIR = require('node:path').join(require('node:os').tmpdir(), 'realvilla-crm-test-storage');
process.env.LEADS_WEBHOOK_SECRET = 'test-leads-secret-test-leads-secret-0001';
