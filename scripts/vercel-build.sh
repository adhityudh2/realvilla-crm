#!/usr/bin/env bash
# Build for the CRM on Vercel (see docs/STAGING.md).
# Builds the three packages. On a preview deployment with DEMO_DATABASE=1 it then wipes the preview database and fills it with
# made-up demo data: four team members, buyers, owners, tasks and appointments, and the website listings,
# read (never written) from the live website.
set -euo pipefail

pnpm --filter @realvilla/shared build
(cd packages/server && rm -rf dist && find . -maxdepth 2 -name '*.tsbuildinfo' -delete && npx nest build)
pnpm --filter ./packages/front build

# The production deployment holds real data, so it is never wiped, whatever DEMO_DATABASE says. Only the
# migrations not run yet are applied, so a new table or column is there before the new code answers.
if [ "${VERCEL_ENV:-}" = "production" ]; then
  echo "Production deployment: running new migrations only (no wipe, no demo data)."
  (cd packages/server && node ./node_modules/typeorm/cli.js migration:run -d dist/database/data-source.js)
  exit 0
fi

if [ "${DEMO_DATABASE:-}" != "1" ]; then
  echo "DEMO_DATABASE is not 1: leaving the database as it is."
  exit 0
fi

echo "Filling the staging database with demo data…"
sessions="$(mktemp)"
seed_env=(BACKGROUND_JOBS=false SANITY_WRITES=off SANITY_DATASET=production COOKIE_SECURE=false PORT=3999)
(cd packages/server && env "${seed_env[@]}" node scripts/demo-seed.js "$sessions")
(cd packages/server && env "${seed_env[@]}" node dist/main.js > /tmp/demo-server.log 2>&1) &
server=$!
trap 'kill $server 2>/dev/null || true; rm -f "$sessions"' EXIT
for _ in $(seq 1 60); do
  curl -sf http://localhost:3999/api/health > /dev/null && break
  sleep 1
done
API_URL=http://localhost:3999/api node packages/front/scripts/ui-screenshots.mjs "$sessions" /tmp/unused --data-only \
  || { tail -50 /tmp/demo-server.log; exit 1; }
echo "Demo data ready."
