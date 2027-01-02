#!/usr/bin/env bash
# The build step on Vercel (see vercel.json): compile and bundle the API, apply
# database migrations on production deployments, build the website.
set -euo pipefail

npm run build --prefix backend
# One CommonJS file for the function: Vercel's runtime cannot require() ES modules.
( cd backend && node scripts/bundle-serverless.mjs )

# Migrations change the shared database, so only production deployments run
# them. They need a direct connection; the Neon integration provides one.
if [[ "${VERCEL_ENV:-}" == "production" ]]; then
  ( cd backend && DATABASE_URL="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}" npx prisma migrate deploy )
else
  echo "Skipping migrations (VERCEL_ENV=${VERCEL_ENV:-unset})."
fi

npm run build --prefix frontend
