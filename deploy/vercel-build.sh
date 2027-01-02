#!/usr/bin/env bash
# The build step on Vercel (see vercel.json): compile the API, apply database
# migrations on production deployments, build the website.
set -euo pipefail

npm run build --prefix backend

# Migrations change the shared database, so only production deployments run
# them. They need a direct connection; the Neon integration provides one.
if [[ "${VERCEL_ENV:-}" == "production" ]]; then
  ( cd backend && DATABASE_URL="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}" npx prisma migrate deploy )
else
  echo "Skipping migrations (VERCEL_ENV=${VERCEL_ENV:-unset})."
fi

npm run build --prefix frontend
