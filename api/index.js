/**
 * Vercel entry point for the staging copy of the CRM (see docs/STAGING.md): the NestJS API as one
 * serverless function. The handler lives in packages/server/src/serverless.ts.
 */
const { handler } = require('../packages/server/dist/serverless');

module.exports = handler;
